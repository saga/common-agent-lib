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
    claim_context=[{"id": "claim-1", "text": "The material proposition to check."}],
)
alias_map, canonical_info = resolve_entity_clusters([document], adapter)
graph = build_graph([document], alias_map, canonical_info)
print(serialize_subgraph(graph, "NASA", hops=2))
```

Graph extraction is an optional branch, not part of ordinary Claim verification. Run it only for material multi-entity or cross-document relationship questions. Pass only relevant material Claims in `claim_context`; each relation must identify the exact Claim IDs it expresses and provide an exact source quote. The pipeline validates those IDs and quote against the supplied chunk. It never copies every chunk Claim ID onto every relation. Entity aliases are namespaced by type; ambiguous same-name endpoints require an explicit type. Relation quotes receive deterministic chunk-relative offsets. A graph edge without a Claim link or exact quote remains a navigation candidate and must not be promoted as auditable evidence.

## Other providers

Implement `GraphExtractor.extract(text, claim_context=None)` and `EntityResolver.resolve(entity_type, entities)`, or use `CallableGraphAdapter` when the provider can return the requested Pydantic schema. Keep provider-specific APIs outside the graph models and pipeline.

## Entity summarization

The optional summarization pass follows the Cookbook's hub-node pattern. It is not part of the default fact-check path; run it only when entity navigation or multi-hop context is useful. It pools caller-supplied source excerpts, adds incoming/outgoing graph relations, and returns `EntityProfile(summary, key_facts, time_range)`. The graph records which source documents and content hashes were supplied. Pass `profile_provenance` with the summarizer provider/model/prompt/task identity; the graph snapshot retains it alongside the profile. Profiles are navigation/context summaries, not evidence; verify every material key fact against the original source before using it in a verdict. Use `summarize_hub_entities(graph, source_documents, adapter)` to reproduce the Cookbook's top-three hub-node pass.

## Snapshot and evaluation

```python
from fact_check_graph import make_snapshot, save_snapshot

snapshot = make_snapshot([document], extractor="claude")
save_snapshot(snapshot, "extraction-snapshot.json")

from fact_check_graph import save_graph_json
save_graph_json(graph, "canonical-graph.json")
```

Evaluate a snapshot against the human-authored seed set:

```bash
PYTHONPATH=src python scripts/evaluate.py graph-snapshot.json
```

`save_snapshot` stores raw per-chunk model outputs; `save_graph_json` stores the resolved directed multigraph, including parallel edges and provenance. The evaluator reports entity, full-triple, endpoint/direction and predicate metrics. The seed set is a smoke-test fixture, not a representative benchmark. Replace or extend it only with human-reviewed gold labels. Model output must never be written back into gold data.

## Trust boundary

Extracted nodes and edges are candidate assertions, not verified facts. Resolution only canonicalizes entity names; it does not establish that a relation is true. Preserve conflicting edges and their source-document provenance. Fact verification must use the TypeScript package's Claim, Evidence and Audit Ledger workflow.
