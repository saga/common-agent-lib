"""Anthropic Cookbook-style extraction, resolution and NetworkX graph assembly."""

import hashlib
import json
from pathlib import Path
from typing import Any

import networkx as nx

from .adapters import EntityResolver, EntitySummarizer, GraphExtractor
from .models import (
    Cluster,
    DocumentGraph,
    Entity,
    EntityMention,
    EntityProfile,
    EntityType,
    ExtractionSnapshot,
    ExtractedGraph,
    ResolvedClusters,
)
from .prompts import EXTRACTION_PROMPT_VERSION


def content_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def extract_document(
    extractor: GraphExtractor,
    document_id: str,
    text: str,
    *,
    chunk_id: str = "0",
    extraction_model: str = "unspecified",
    claim_ids: list[str] | None = None,
    source_location: dict[str, str | int] | None = None,
    source_quote: str | None = None,
    provider: str | None = None,
    model_version: str | None = None,
    prompt_version: str | None = None,
    extraction_run_id: str | None = None,
    task_id: str | None = None,
    worker_id: str | None = None,
) -> DocumentGraph:
    """Run one joint structured extraction for one caller-supplied document chunk."""
    extracted = extractor.extract(text)
    validate_extracted_graph(extracted)
    if source_quote is not None and source_quote not in text:
        raise ValueError("source_quote must be an exact substring of the supplied chunk.")
    return DocumentGraph(
        document_id=document_id,
        chunk_id=chunk_id,
        content_hash=content_sha256(text),
        extraction_model=extraction_model,
        provider=provider,
        model_version=model_version,
        prompt_version=prompt_version or EXTRACTION_PROMPT_VERSION,
        extraction_run_id=extraction_run_id,
        task_id=task_id,
        worker_id=worker_id,
        claim_ids=claim_ids or [],
        source_location=source_location,
        source_quote=source_quote,
        entity_mentions=[
            EntityMention(
                id=f"{document_id}:{chunk_id}:{entity.name}:{start}",
                entity_name=entity.name,
                start_char=start,
                end_char=start + len(entity.name),
                quote=entity.name,
            )
            for entity in extracted.entities
            for start in _find_exact_occurrences(text, entity.name)
        ],
        entities=extracted.entities,
        relations=extracted.relations,
    )


def _find_exact_occurrences(text: str, value: str) -> list[int]:
    """Return non-overlapping exact source offsets; never ask the model to invent spans."""
    if not value:
        return []
    positions: list[int] = []
    cursor = 0
    while True:
        position = text.find(value, cursor)
        if position < 0:
            break
        positions.append(position)
        cursor = position + max(1, len(value))
    return positions


def validate_extracted_graph(graph: ExtractedGraph) -> None:
    names = {entity.name for entity in graph.entities}
    if len(names) != len(graph.entities):
        raise ValueError("An extraction contains duplicate entity names.")
    for relation in graph.relations:
        if relation.source not in names or relation.target not in names:
            raise ValueError(
                f"Relation endpoint missing from extracted entities: "
                f"{relation.source!r} -> {relation.target!r}"
            )


def resolve_entity_clusters(
    documents: list[DocumentGraph],
    resolver: EntityResolver,
) -> tuple[dict[str, str], dict[str, dict[str, Any]]]:
    """Resolve names by entity type; preserve omitted names and failures as singletons."""
    grouped: dict[str, dict[str, str]] = {}
    for document in documents:
        for entity in document.entities:
            grouped.setdefault(entity.type, {}).setdefault(entity.name, entity.description)

    alias_to_canonical: dict[str, str] = {}
    canonical_info: dict[str, dict[str, Any]] = {}

    for entity_type, name_descriptions in grouped.items():
        inputs = [
            {"name": name, "description": description}
            for name, description in name_descriptions.items()
        ]
        try:
            resolved = resolver.resolve(entity_type, inputs)
            clusters = _validated_clusters(resolved, set(name_descriptions))
        except Exception:
            # Cookbook's safe fallback: a failed resolution must never lose nodes.
            clusters = [
                Cluster(canonical=name, aliases=[name])
                for name in name_descriptions
            ]

        for cluster in clusters:
            canonical_info[cluster.canonical] = {
                "type": entity_type,
                "aliases": list(cluster.aliases),
            }
            for alias in cluster.aliases:
                alias_to_canonical[alias] = cluster.canonical

    return alias_to_canonical, canonical_info


def _validated_clusters(
    resolved: ResolvedClusters, input_names: set[str]
) -> list[Cluster]:
    clusters: list[Cluster] = []
    seen: set[str] = set()
    duplicates: set[str] = set()
    for cluster in resolved.clusters:
        aliases = list(cluster.aliases)
        if not aliases:
            raise ValueError(f"Resolver cluster {cluster.canonical!r} has no aliases.")
        for alias in aliases:
            if alias in seen:
                duplicates.add(alias)
            seen.add(alias)
        clusters.append(Cluster(canonical=cluster.canonical, aliases=aliases))

    unknown = seen - input_names
    if unknown or duplicates:
        raise ValueError(
            f"Invalid resolver output (unknown={sorted(unknown)}, "
            f"duplicates={sorted(duplicates)})."
        )
    # Explicitly preserve resolver omissions as singleton clusters.
    missing = input_names - seen
    clusters.extend(Cluster(canonical=name, aliases=[name]) for name in sorted(missing))
    return clusters


def build_graph(
    documents: list[DocumentGraph],
    alias_to_canonical: dict[str, str],
    canonical_info: dict[str, dict[str, Any]],
) -> nx.MultiDiGraph:
    """Build a directed multigraph, preserving predicate and source provenance."""
    graph = nx.MultiDiGraph()
    for canonical, info in canonical_info.items():
        graph.add_node(
            canonical,
            type=info["type"],
            aliases=info["aliases"],
            source_documents=[],
            mention_count=0,
        )

    for document in documents:
        for entity in document.entities:
            canonical = alias_to_canonical[entity.name]
            node = graph.nodes[canonical]
            node["mention_count"] += 1
            if document.document_id not in node["source_documents"]:
                node["source_documents"].append(document.document_id)
            descriptions = node.setdefault("descriptions", [])
            if entity.description and entity.description not in descriptions:
                descriptions.append(entity.description)
            mention_records = [
                mention.model_dump(mode="json")
                for mention in document.entity_mentions
                if mention.entity_name == entity.name
            ]
            node.setdefault("source_mentions", []).append({
                "surface_name": entity.name,
                "exact_mentions": mention_records,
                "document_id": document.document_id,
                "chunk_id": document.chunk_id,
                "content_hash": document.content_hash,
                "claim_ids": list(document.claim_ids),
                "source_location": document.source_location,
                "source_quote": document.source_quote,
                "extraction_run_id": document.extraction_run_id,
                "task_id": document.task_id,
                "worker_id": document.worker_id,
                "extraction_model": document.extraction_model,
                "model_version": document.model_version,
                "prompt_version": document.prompt_version,
            })

        for index, relation in enumerate(document.relations):
            source = alias_to_canonical[relation.source]
            target = alias_to_canonical[relation.target]
            graph.add_edge(
                source,
                target,
                key=f"{document.document_id}:{document.chunk_id}:{index}",
                predicate=relation.predicate,
                source_document=document.document_id,
                chunk_id=document.chunk_id,
                claim_ids=list(document.claim_ids),
                source_location=document.source_location,
                source_quote=document.source_quote,
                assertion_status="candidate",
                content_hash=document.content_hash,
                extraction_run_id=document.extraction_run_id,
                task_id=document.task_id,
                worker_id=document.worker_id,
                extraction_model=document.extraction_model,
                model_version=document.model_version,
                prompt_version=document.prompt_version,
            )
    return graph


def serialize_subgraph(graph: nx.MultiDiGraph, center: str, hops: int = 2) -> str:
    """Serialize a bounded neighborhood as Cookbook-style triples."""
    if center not in graph:
        return ""
    nodes = {center}
    frontier = {center}
    for _ in range(max(0, hops)):
        next_frontier: set[str] = set()
        for node in frontier:
            next_frontier.update(graph.successors(node))
            next_frontier.update(graph.predecessors(node))
        frontier = next_frontier - nodes
        nodes.update(frontier)
    subgraph = graph.subgraph(nodes)
    lines = [
        f"({source}) --[{data['predicate']}]--> ({target})"
        for source, target, _, data in subgraph.edges(keys=True, data=True)
    ]
    return "\n".join(sorted(lines))


def make_snapshot(
    documents: list[DocumentGraph],
    *,
    extractor: str,
    run_id: str | None = None,
    created_at: str | None = None,
) -> ExtractionSnapshot:
    return ExtractionSnapshot(
        extractor=extractor,
        prompt_version=EXTRACTION_PROMPT_VERSION,
        run_id=run_id,
        created_at=created_at,
        documents=documents,
    )


def save_snapshot(snapshot: ExtractionSnapshot, path: str | Path) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(snapshot.model_dump(mode="json"), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def load_snapshot(path: str | Path) -> ExtractionSnapshot:
    return ExtractionSnapshot.model_validate_json(Path(path).read_text(encoding="utf-8"))


def summarize_entity(
    graph: nx.MultiDiGraph,
    name: str,
    source_documents: dict[str, str],
    summarizer: EntitySummarizer,
    *,
    profile_provenance: dict[str, str] | None = None,
) -> EntityProfile:
    """Create a Cookbook-style profile from source excerpts and graph neighborhood."""
    if name not in graph:
        raise KeyError(f"Unknown graph entity: {name}")
    document_ids = graph.nodes[name].get("source_documents", [])
    excerpts = "\n\n".join(
        f"[{document_id}]\n{source_documents[document_id]}"
        for document_id in document_ids
        if document_id in source_documents
    )
    if not excerpts:
        raise ValueError(f"No source excerpts supplied for entity {name!r}.")

    relation_lines = [
        f"- {name} --{data['predicate']}--> {target}"
        for _, target, _, data in graph.out_edges(name, keys=True, data=True)
    ]
    relation_lines.extend(
        f"- {source} --{data['predicate']}--> {name}"
        for source, _, _, data in graph.in_edges(name, keys=True, data=True)
    )
    profile = summarizer.summarize(
        name,
        graph.nodes[name]["type"],
        excerpts,
        "\n".join(sorted(set(relation_lines))),
    )
    # Profiles are derived summaries, not Evidence passages or verified facts.
    graph.nodes[name]["profile"] = profile.model_dump(mode="json")
    graph.nodes[name]["profile_source_documents"] = [
        document_id for document_id in document_ids if document_id in source_documents
    ]
    graph.nodes[name]["profile_source_content_hashes"] = sorted({
        mention["content_hash"]
        for mention in graph.nodes[name].get("source_mentions", [])
        if mention.get("content_hash")
    })
    graph.nodes[name]["profile_provenance"] = dict(profile_provenance or {})
    return profile


def summarize_hub_entities(
    graph: nx.MultiDiGraph,
    source_documents: dict[str, str],
    summarizer: EntitySummarizer,
    *,
    limit: int = 3,
    profile_provenance: dict[str, str] | None = None,
) -> dict[str, EntityProfile]:
    """Summarize the highest-degree nodes, following the Cookbook's hub-node pass."""
    if limit < 1:
        return {}
    hub_nodes = [
        node for node, _ in sorted(graph.degree(), key=lambda item: -item[1])[:limit]
    ]
    profiles: dict[str, EntityProfile] = {}
    for name in hub_nodes:
        if graph.nodes[name].get("source_documents"):
            profiles[name] = summarize_entity(
                graph, name, source_documents, summarizer,
                profile_provenance=profile_provenance,
            )
    return profiles


def save_graph_json(graph: nx.MultiDiGraph, path: str | Path) -> None:
    """Persist the canonical in-memory graph as a portable JSON document."""
    payload = {
        "schema_version": 1,
        "directed": True,
        "multigraph": True,
        "nodes": [
            {"id": node, **attributes}
            for node, attributes in graph.nodes(data=True)
        ],
        "edges": [
            {"source": source, "target": target, "key": key, **attributes}
            for source, target, key, attributes in graph.edges(keys=True, data=True)
        ],
    }
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def load_graph_json(path: str | Path) -> nx.MultiDiGraph:
    """Load a graph saved by save_graph_json without losing parallel edges."""
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    if payload.get("schema_version") != 1 or not payload.get("directed") or not payload.get("multigraph"):
        raise ValueError("Unsupported or invalid graph JSON snapshot.")
    graph = nx.MultiDiGraph()
    for node in payload.get("nodes", []):
        attributes = dict(node)
        node_id = attributes.pop("id")
        graph.add_node(node_id, **attributes)
    for edge in payload.get("edges", []):
        attributes = dict(edge)
        source = attributes.pop("source")
        target = attributes.pop("target")
        key = attributes.pop("key")
        if source not in graph or target not in graph:
            raise ValueError(f"Graph edge has unknown endpoint: {source!r} -> {target!r}")
        graph.add_edge(source, target, key=key, **attributes)
    return graph
