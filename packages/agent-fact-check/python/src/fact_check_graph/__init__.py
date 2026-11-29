"""Anthropic Cookbook-style Fact Check graph extraction."""

from .adapters import (
    CallableGraphAdapter,
    ClaudeGraphAdapter,
    EntityResolver,
    GraphExtractor,
)
from .evaluation import evaluate_document, macro_average, precision_recall_f1
from .models import (
    Cluster,
    DocumentGraph,
    Entity,
    EntityType,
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
    make_snapshot,
    resolve_entity_clusters,
    save_snapshot,
    serialize_subgraph,
    validate_extracted_graph,
)

__all__ = [
    "CallableGraphAdapter", "ClaudeGraphAdapter", "EntityResolver", "GraphExtractor",
    "Cluster", "DocumentGraph", "Entity", "EntityType", "ExtractedGraph",
    "ExtractionSnapshot", "Relation", "ResolvedClusters",
    "build_graph", "content_sha256", "extract_document", "load_snapshot",
    "make_snapshot", "resolve_entity_clusters", "save_snapshot",
    "serialize_subgraph", "validate_extracted_graph",
    "evaluate_document", "macro_average", "precision_recall_f1",
]
