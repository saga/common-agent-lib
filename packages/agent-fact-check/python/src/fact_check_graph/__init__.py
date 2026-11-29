"""Anthropic Cookbook-style Fact Check graph extraction."""

from .adapters import (
    CallableGraphAdapter,
    ClaudeGraphAdapter,
    EntityResolver,
    EntitySummarizer,
    GraphExtractor,
)
from .evaluation import evaluate_document, macro_average, precision_recall_f1
from .models import (
    Cluster,
    DocumentGraph,
    Entity,
    EntityMention,
    EntityType,
    EntityProfile,
    TimeRange,
    ExtractedGraph,
    ExtractionSnapshot,
    Relation,
    ResolvedClusters,
)
from .pipeline import (
    build_graph,
    content_sha256,
    extract_document,
    load_snapshot,
    load_graph_json,
    make_snapshot,
    resolve_entity_clusters,
    save_snapshot,
    save_graph_json,
    serialize_subgraph,
    summarize_entity,
    summarize_hub_entities,
    validate_extracted_graph,
)

__all__ = [
    "CallableGraphAdapter", "ClaudeGraphAdapter", "EntityResolver", "EntitySummarizer", "GraphExtractor",
    "Cluster", "DocumentGraph", "Entity", "EntityMention", "EntityType", "ExtractedGraph",
    "ExtractionSnapshot", "EntityProfile", "TimeRange", "Relation", "ResolvedClusters",
    "build_graph", "content_sha256", "extract_document", "load_snapshot", "load_graph_json",
    "make_snapshot", "resolve_entity_clusters", "save_snapshot", "save_graph_json",
    "serialize_subgraph", "summarize_entity", "summarize_hub_entities", "validate_extracted_graph",
    "evaluate_document", "macro_average", "precision_recall_f1",
]
