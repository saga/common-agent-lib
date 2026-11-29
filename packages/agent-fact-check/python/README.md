# Fact Check graph extraction (Python)

This subpackage follows Anthropic's [Knowledge Graph Construction with Claude](https://github.com/anthropics/claude-cookbooks/tree/main/capabilities/knowledge_graph) Cookbook: Pydantic structured output, joint entity/relation extraction, description-assisted entity resolution by type, NetworkX `MultiDiGraph`, bounded subgraph serialization, hub-entity summarization and gold-set P/R/F1 evaluation.

## Install

From this directory:

```bash
python -m pip install -e '.[dev,claude]'
pytest
```

The `claude` extra is optional. The core package only requires Pydantic and NetworkX.

## Claude usage

```python
import anthropic

from fact_check_graph import (
    ClaudeGraphAdapter,
    build_graph,
    extract_document,
    resolve_entity_clusters,
    serialize_subgraph,
)

adapter = ClaudeGraphAdapter(anthropic.Anthropic())
document = extract_document(
    adapter,
    document_id="annual-report-2025",
    text="The document text for one chunk...",
    extraction_model="claude-haiku-5-5",
)
alias_map, canonical_info = resolve_entity_clusters([document], adapter)
graph = build_graph([document], alias_map, canonical_info)
print(serialize_subgraph(graph, "NASA", hops=2))
```

For large documents, the caller supplies chunks and invokes `extract_document` once per chunk. Keep chunk boundaries and source offsets in the host parser; this package does not invent offsets or claim that a graph edge is verified evidence.

## Other providers

Implement `GraphExtractor.extract(text)` and `EntityResolver.resolve(entity_type, entities)`, or use `CallableGraphAdapter` when the provider can return the requested Pydantic schema. Keep provider-specific APIs outside the graph models and pipeline.

## Entity summarization\n\nThe optional summarization pass follows the Cookbook's hub-node pattern. It pools caller-supplied source excerpts, adds incoming/outgoing graph relations, and returns `EntityProfile(summary, key_facts, time_range)`. The graph records which source documents were supplied. Profiles are navigation/context summaries, not evidence; verify every material key fact against the original source before using it in a verdict.\n\n## Snapshot and evaluation

```python
from fact_check_graph import make_snapshot, save_snapshot

snapshot = make_snapshot([document], extractor="claude")
save_snapshot(snapshot, "graph-snapshot.json")
```

Evaluate a snapshot against the human-authored seed set:

```bash
PYTHONPATH=src python scripts/evaluate.py graph-snapshot.json
```

The evaluator reports entity, full-triple, endpoint/direction and predicate metrics. The seed set is a smoke-test fixture, not a representative benchmark. Replace or extend it only with human-reviewed gold labels. Model output must never be written back into gold data.

## Trust boundary

Extracted nodes and edges are candidate assertions, not verified facts. Resolution only canonicalizes entity names; it does not establish that a relation is true. Preserve conflicting edges and their source-document provenance. Fact verification must use the TypeScript package's Claim, Evidence and Audit Ledger workflow.
