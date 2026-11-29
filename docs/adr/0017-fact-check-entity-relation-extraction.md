# ADR 0017: Adopt Anthropic's knowledge-graph extraction workflow for Fact Check

- Status: Accepted
- Date: 2026-11-29

## Context

Fact Check needs entity and relation extraction to detect direction errors, cross-document inconsistencies and multi-hop relationships. The existing TypeScript package deliberately owns provider-neutral verification contracts and deterministic validation; it should not grow a second, bespoke graph-extraction framework.

Anthropic's [Knowledge Graph Construction with Claude](https://github.com/anthropics/claude-cookbooks/tree/main/capabilities/knowledge_graph) cookbook provides a concrete, small implementation: Pydantic structured output, one joint entity/relation extraction call per document, description-assisted entity resolution by type, a NetworkX MultiDiGraph, serialized subgraphs for multi-hop questions, and gold-set precision/recall evaluation.

The cookbook is Claude-specific at the API boundary, but its schemas, prompts, graph model and workflow are portable.

## Decision

Adopt the Cookbook as the implementation baseline, preserving its core shapes and behavior wherever possible.

1. Use Python, Pydantic and NetworkX for graph extraction and graph operations.
2. Keep the Cookbook's core schemas: `Entity(name, type, description)`, `Relation(source, predicate, target)`, `ExtractedGraph(entities, relations)`, `Cluster(canonical, aliases)` and `ResolvedClusters(clusters)`.
3. Extract entities and relations together in one structured-output call per supplied document chunk. Keep the Cookbook's central-entity guidance, grounded descriptions, short verb-phrase predicates and endpoint constraint.
4. Resolve surface forms after extraction, grouped by entity type. Use descriptions as context; require every input name to occur exactly once in the returned clusters.
5. Apply the Cookbook's safe fallback: names omitted by the resolver become singleton clusters; resolver/API failures preserve all names as singleton clusters. Never silently drop a node.
6. Build a directed multigraph. Preserve edge direction, predicate and source-document provenance; do not collapse parallel relations.
7. Serialize only relevant subgraphs for multi-hop reasoning.
8. Evaluate against human-authored JSON gold data with per-document Entity and Relation precision, recall and F1. Also report predicate and direction separately because endpoint-only relation scoring is insufficient for Fact Check.
9. Keep extraction, resolution and graph logic independent of the Claude SDK. The Claude adapter uses `client.messages.parse()`; other providers implement the same small contracts using their own structured-output or tool-calling capability.
10. Use JSON snapshots and in-memory NetworkX graphs initially. Do not add SQLite, a graph database, embeddings or a new orchestration runtime until a demonstrated workload requires them.

## Fact Check-specific extensions

The Cookbook is a graph-construction example, not an evidence-audit system. Add only the minimum extension needed to make its output auditable:

- Attach document ID, chunk ID, content hash, and optional host-supplied Claim IDs, source location and exact source quote to each extraction result; copy this provenance onto graph edges and preserve the raw structured result. The quote is validated as an exact substring of the supplied chunk.
- Keep source mentions and relation assertions traceable to the source chunk. Exact quote/span capture and Evidence Ledger linkage are a subsequent integration step; they must not be fabricated by the graph builder.
- Treat extracted relations as candidate assertions, never as verified facts.
- Preserve conflicting assertions and their provenance. Canonicalization may merge entity identities, but must not merge away distinct predicates, directions or source assertions.
- Validate relation endpoints and resolver cluster coverage in code before graph construction.

These extensions wrap the Cookbook objects; they do not replace its core extraction schema.

## Consequences

- The graph workflow is implemented in a Python subpackage; the existing TypeScript package remains the provider-neutral Fact Check contract, audit validator and evaluation surface.
- Claude is the first adapter, not a domain dependency. Non-Claude adapters can reuse the same Pydantic models and prompts.
- NetworkX and JSON are sufficient for the initial workflow and test fixtures.
- The implementation can later add persistence behind a separate adapter without changing extraction or resolution.
- A graph edge is an extracted assertion with provenance, not proof of truth. Verification remains the responsibility of the existing Claim/Evidence/Audit workflow.

## References

- [Anthropic Claude Cookbook: Knowledge Graph Construction](https://github.com/anthropics/claude-cookbooks/tree/main/capabilities/knowledge_graph)
- [Cookbook guide notebook](https://github.com/anthropics/claude-cookbooks/blob/main/capabilities/knowledge_graph/guide.ipynb)
- [Cookbook extraction evaluation](https://github.com/anthropics/claude-cookbooks/tree/main/capabilities/knowledge_graph/evaluation)


## 2026-11-29 amendment: include Cookbook entity summarization

The first implementation also adopts the Cookbook's hub-entity summarization stage:

- Define the Cookbook-compatible `TimeRange` and `EntityProfile(summary, key_facts, time_range)` Pydantic schemas.
- Summarize the highest-degree graph nodes from their source-document excerpts and incoming/outgoing graph relations; default to the Cookbook's top-three hub-node pass.
- Reuse the synthesis model/provider adapter for resolution and summarization.
- Keep the source-document IDs used for each profile on the graph node.
- Treat profiles and key facts as derived navigation/context, not as Evidence passages or verified facts. Every key fact still needs a source-level Claim/Evidence check before it can support a verdict.

This adds the Cookbook's summarization stage without changing the core Entity, Relation, ExtractedGraph or MultiDiGraph model.


## 2026-11-29 amendment: connect graph assertions to the Audit Ledger

The first TypeScript integration keeps the graph model separate while making its assertions auditable:

- `relationAssertionsFromGraph()` converts the Python NetworkX JSON edge format to TypeScript `RelationAssertion` records.
- An assertion retains subject, predicate, object, source document/chunk, Claim IDs, exact source quote and parser location.
- `AuditLedger` accepts optional `relationAssertions` and `relationEvidenceLinks`; the deterministic validator checks endpoints, Claim references, source-document identity, quote traceability, and evidence passage references.
- Relation evidence links are separate from Claim evidence links. A source passage may support a Claim without necessarily supporting every extracted relation in that Claim.
- Assertions without Claim IDs or exact source quotes remain validation failures; the bridge does not invent provenance.

This is the minimum bridge between the Cookbook graph and the existing Fact Check audit model. It does not make graph extraction a truth verdict and does not add a new graph database.


## 2026-11-29 amendment: do not add a parallel standalone Fact model

For the first implementation, the existing `Claim` remains the unit of verification. The structured `RelationAssertion` is the graph representation extracted from that Claim; it is not a second independently mutable Fact record.

- Keep original wording, document location, metrics and qualifiers on the existing Claim.
- Keep the extracted subject-predicate-object triple as a candidate RelationAssertion linked to one or more Claim IDs.
- Keep inspected evidence on EvidencePassages and link it to the specific relation through RelationEvidenceLink when the passage actually bears on that relation.
- Continue using Claim metrics and deterministic numeric checks for scalar facts that do not naturally form entity-to-entity edges.

This avoids duplicating Claim lifecycle, time qualifiers and evidence state in a second Fact store. A richer Fact model should be considered only if real cross-document use cases cannot be represented by Claim + RelationAssertion + Evidence.
