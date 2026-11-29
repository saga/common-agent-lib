from pathlib import Path

import networkx as nx
import pytest

from fact_check_graph import (
    Cluster,
    DocumentGraph,
    Entity,
    ExtractedGraph,
    Relation,
    ResolvedClusters,
    build_graph,
    load_snapshot,
    make_snapshot,
    resolve_entity_clusters,
    save_snapshot,
    serialize_subgraph,
    validate_extracted_graph,
)


class FakeExtractor:
    def extract(self, text):
        return ExtractedGraph(
            entities=[
                Entity(name="NASA", type="ORGANIZATION", description="US space agency"),
                Entity(name="Apollo 11", type="EVENT", description="Lunar mission"),
            ],
            relations=[Relation(source="NASA", predicate="operated", target="Apollo 11")],
        )


class FakeResolver:
    def resolve(self, entity_type, entities):
        names = [item["name"] for item in entities]
        return ResolvedClusters(clusters=[
            Cluster(canonical=name, aliases=[name]) for name in names
        ])


class IncompleteResolver:
    def resolve(self, entity_type, entities):
        return ResolvedClusters(clusters=[])


class FailingResolver:
    def resolve(self, entity_type, entities):
        raise RuntimeError("provider unavailable")


def test_extract_validate_and_build_multidigraph():
    from fact_check_graph import extract_document

    document = extract_document(
        FakeExtractor(), "doc-1", "NASA operated Apollo 11.", extraction_model="fake"
    )
    aliases, canonical = resolve_entity_clusters([document], FakeResolver())
    graph = build_graph([document], aliases, canonical)

    assert isinstance(graph, nx.MultiDiGraph)
    assert graph.number_of_edges() == 1
    assert graph.edges["NASA", "Apollo 11", "doc-1:0:0"]["predicate"] == "operated"
    assert graph.edges["NASA", "Apollo 11", "doc-1:0:0"]["assertion_status"] == "candidate"


def test_resolver_omissions_are_preserved_as_singletons():
    document = DocumentGraph(
        document_id="d", chunk_id="0", extraction_model="fake",
        entities=[
            Entity(name="NASA", type="ORGANIZATION", description="Agency"),
            Entity(name="ESA", type="ORGANIZATION", description="Agency"),
        ],
        relations=[],
    )
    aliases, canonical = resolve_entity_clusters([document], IncompleteResolver())
    assert aliases == {"NASA": "NASA", "ESA": "ESA"}
    assert set(canonical) == {"NASA", "ESA"}


def test_resolver_failure_preserves_all_entities():
    document = DocumentGraph(
        document_id="d", chunk_id="0", extraction_model="fake",
        entities=[Entity(name="NASA", type="ORGANIZATION", description="Agency")],
        relations=[],
    )
    aliases, canonical = resolve_entity_clusters([document], FailingResolver())
    assert aliases["NASA"] == "NASA"
    assert "NASA" in canonical


def test_invalid_relation_endpoint_is_rejected():
    graph = ExtractedGraph(
        entities=[Entity(name="A", type="ORGANIZATION", description="A")],
        relations=[Relation(source="A", predicate="owns", target="B")],
    )
    with pytest.raises(ValueError, match="endpoint"):
        validate_extracted_graph(graph)


def test_subgraph_serialization_keeps_direction_and_predicate():
    document = DocumentGraph(
        document_id="d", chunk_id="0", extraction_model="fake",
        entities=[
            Entity(name="A", type="ORGANIZATION", description="A"),
            Entity(name="B", type="ORGANIZATION", description="B"),
        ],
        relations=[Relation(source="A", predicate="acquired", target="B")],
    )
    aliases, canonical = resolve_entity_clusters([document], FakeResolver())
    graph = build_graph([document], aliases, canonical)
    assert serialize_subgraph(graph, "A", 1) == "(A) --[acquired]--> (B)"


def test_json_snapshot_round_trip(tmp_path: Path):
    document = DocumentGraph(
        document_id="d", chunk_id="0", extraction_model="fake",
        entities=[Entity(name="A", type="ORGANIZATION", description="A")],
        relations=[],
    )
    snapshot = make_snapshot([document], extractor="fake")
    path = tmp_path / "snapshot.json"
    save_snapshot(snapshot, path)
    loaded = load_snapshot(path)
    assert loaded.documents[0].document_id == "d"
    assert loaded.documents[0].content_hash == document.content_hash


def test_relation_edge_retains_claim_and_source_location():
    from fact_check_graph import extract_document

    quote = "NASA operated Apollo 11."
    document = extract_document(
        FakeExtractor(),
        "doc-claim",
        quote,
        extraction_model="fake",
        claim_ids=["claim-1"],
        source_location={"page": 2, "paragraph": 4},
        source_quote=quote,
    )
    aliases, canonical = resolve_entity_clusters([document], FakeResolver())
    graph = build_graph([document], aliases, canonical)
    edge = graph.edges["NASA", "Apollo 11", "doc-claim:0:0"]
    assert edge["claim_ids"] == ["claim-1"]
    assert edge["source_location"] == {"page": 2, "paragraph": 4}
    assert edge["source_quote"] == quote


def test_source_quote_must_match_supplied_chunk():
    from fact_check_graph import extract_document

    with pytest.raises(ValueError, match="exact substring"):
        extract_document(
            FakeExtractor(), "doc", "actual text", source_quote="invented quote"
        )


def test_resolver_can_choose_a_canonical_name_not_present_as_a_surface_form():
    document = DocumentGraph(
        document_id="d", chunk_id="0", extraction_model="fake",
        entities=[
            Entity(name="NASA", type="ORGANIZATION", description="US space agency"),
            Entity(name="National Aeronautics and Space Administration", type="ORGANIZATION", description="US space agency"),
        ],
        relations=[],
    )

    class CanonicalResolver:
        def resolve(self, entity_type, entities):
            return ResolvedClusters(clusters=[
                Cluster(
                    canonical="United States National Aeronautics and Space Administration",
                    aliases=[item["name"] for item in entities],
                )
            ])

    aliases, canonical = resolve_entity_clusters([document], CanonicalResolver())
    canonical_name = "United States National Aeronautics and Space Administration"
    assert aliases["NASA"] == canonical_name
    assert aliases["National Aeronautics and Space Administration"] == canonical_name
    assert canonical[canonical_name]["type"] == "ORGANIZATION"


def test_graph_json_round_trip_preserves_parallel_directed_edges(tmp_path: Path):
    from fact_check_graph import load_graph_json, save_graph_json

    document = DocumentGraph(
        document_id="d", chunk_id="0", extraction_model="fake",
        entities=[
            Entity(name="A", type="ORGANIZATION", description="A"),
            Entity(name="B", type="ORGANIZATION", description="B"),
        ],
        relations=[
            Relation(source="A", predicate="owns", target="B"),
            Relation(source="A", predicate="supplies", target="B"),
            Relation(source="B", predicate="depends on", target="A"),
        ],
    )
    aliases, canonical = resolve_entity_clusters([document], FakeResolver())
    graph = build_graph([document], aliases, canonical)
    path = tmp_path / "graph.json"
    save_graph_json(graph, path)
    loaded = load_graph_json(path)

    assert isinstance(loaded, nx.MultiDiGraph)
    assert loaded.number_of_edges() == 3
    predicates = {
        data["predicate"]
        for _, _, _, data in loaded.edges(keys=True, data=True)
    }
    assert predicates == {"owns", "supplies", "depends on"}
    assert loaded.has_edge("A", "B")
    assert loaded.has_edge("B", "A")


def test_extraction_run_and_worker_provenance_survive_graph_snapshot(tmp_path: Path):
    from fact_check_graph import extract_document, load_graph_json, save_graph_json

    text = "NASA operated Apollo 11."
    document = extract_document(
        FakeExtractor(), "doc-provenance", text,
        chunk_id="page-1-block-3",
        extraction_model="claude-haiku-5-5",
        provider="anthropic",
        model_version="claude-haiku-5-5",
        prompt_version="kg-extraction-v1",
        extraction_run_id="run-2026-11-29-001",
        task_id="audit-1:chunk:3",
        worker_id="chunk-extractor-3",
        claim_ids=["claim-42"],
        source_location={"page": 1, "paragraph": 3},
        source_quote=text,
    )
    aliases, canonical = resolve_entity_clusters([document], FakeResolver())
    graph = build_graph([document], aliases, canonical)

    edge = graph.edges["NASA", "Apollo 11", "doc-provenance:page-1-block-3:0"]
    assert edge["content_hash"] == document.content_hash
    assert edge["extraction_run_id"] == "run-2026-11-29-001"
    assert edge["task_id"] == "audit-1:chunk:3"
    assert edge["worker_id"] == "chunk-extractor-3"
    assert graph.nodes["NASA"]["source_mentions"][0]["source_quote"] == text
    assert graph.nodes["NASA"]["source_mentions"][0]["exact_mentions"][0]["quote"] == "NASA"
    assert graph.nodes["NASA"]["source_mentions"][0]["exact_mentions"][0]["start_char"] == 0

    path = tmp_path / "lineage-graph.json"
    save_graph_json(graph, path)
    restored = load_graph_json(path)
    assert restored.edges["NASA", "Apollo 11", "doc-provenance:page-1-block-3:0"]["prompt_version"] == "kg-extraction-v1"
