# ADR 0018: Provenance, credibility ratings and isolated Fact Check workers

- Status: Accepted
- Date: 2026-11-29

## Context

The current Fact Check package preserves document snapshots, Claims, sources, inspected passages, evidence links, relation assertions and basic assessment confidence. It does not yet provide one consistent answer to:
- which parser/model/agent/prompt version produced each extraction or assessment;
- whether every entity mention and relation can be traced back to a frozen source chunk;
- how evidence strength is rated, who made that rating, and which evidence was used;
- how independent Claim checks avoid inheriting sibling-agent conclusions and context contamination.

A single numeric "confidence" is unsafe: confidence in a model's answer is not the same as evidence strength, and evidence strength is not the probability that a proposition is true.

## Decisions

### 1. Preserve a complete lineage chain

Use stable IDs and immutable references across:
`DocumentSnapshot -> DocumentBlock -> Claim -> ExtractionRun/WorkItem -> EntityMention/RelationAssertion -> EvidenceSource -> EvidencePassage -> EvidenceLink -> Assessment/Rating`.

Persist document content hashes, chunk hashes, parser identity/version, extraction provider/model/version, prompt/schema version, run/task/worker IDs, source locations and exact source quotes when supplied by the host parser. Never fabricate a quote or offset. Graph node mentions and edges carry their own document/chunk/claim and extraction-run lineage. Entity surface forms receive deterministic exact-string character spans within the supplied chunk; the host parser maps chunk-relative offsets back to page/paragraph coordinates. If a surface form is not literally present, no exact span is fabricated.

The original source document remains the authority for quoted text. A completed audit must reference an immutable stored original-document artifact with the same content hash; normalized text, parser source maps, source captures, graph snapshots, worker outputs and reports may be stored as separately hashed artifact references. A derived EntityProfile is a convenience summary and must retain the IDs of its source documents; it is not evidence.

### 2. Separate three kinds of judgment

- **Claim verdict**: supported, partially supported, contradicted, unverifiable, outdated, misleading or not a factual claim.
- **Assessment confidence**: confidence that the review process applied the method correctly; it is not truth probability.
- **Credibility rating**: qualitative strength of the inspected evidence for a specific Claim, RelationAssertion or entity-identity match.

Credibility uses qualitative levels (`very_high`, `high`, `moderate`, `low`, `insufficient`) and explicit dimensions: source quality, evidence directness, independence, consistency, temporal relevance and scope match. Do not convert these into a pseudo-precise probability or silently average them into a score.

Every rating records the target, dimension assessments, rationale, evidence passage IDs and/or completed search IDs, timestamp, rubric version and assessor identity. The assessor identity includes human/agent/model/rule kind; model assessments record provider/model and prompt version. Ratings are append-only: revisions supersede earlier ratings rather than overwrite them.

Entity identity resolution is a separate assessment from whether claims about that entity are true.

### 3. Isolate work by natural verification unit

Use independent workers for document-chunk extraction, Claim verification, RelationAssertion verification, entity resolution and entity-profile synthesis when the host runtime supports subagents.

Each work item receives:
- its own frozen subject input and content hashes;
- only explicitly approved shared context references;
- no sibling worker outputs by default;
- no mutable shared conversation memory;
- an execution record with worker identity, model/provider/prompt/runtime versions, timestamps, input hashes, output references and status.

Do not share intermediate conclusions between independent Claim verifiers. A separate reducer/lead agent merges completed outputs against the Audit Ledger contracts, detects conflicts and asks for targeted follow-up. Entity resolution and graph assembly are explicit dependent stages, not ambient context shared by all workers.

This ADR defines provider-neutral work contracts, not a new mandatory orchestration runtime. The host may implement them with Copilot SDK, Claude Agent SDK, CodeBuddy, deepagents or another runtime.

### 4. Persist structured records, not agent conversations as the source of truth

The Audit Ledger and versioned JSON snapshots are the canonical audit artifacts. Worker transcripts may be retained as optional diagnostics, but they do not replace source excerpts, evidence links, ratings or execution records.

Continue using JSON snapshots initially. Do not introduce a database solely for this feature; choose SQLite/PostgreSQL only when cross-run concurrent writes, indexing or shared service access requires it.

## Consequences

- The system can identify who or what produced a rating and reproduce the evidence basis.
- Users can distinguish weak evidence from an unverifiable claim and from a low-confidence review process.
- Independent Claim workers reduce anchoring and context contamination; they do not guarantee correctness, so deterministic validation and a merge/review stage remain required.
- Existing host runtimes must persist work execution records and enforce the isolation contract. A type definition alone cannot enforce process-level sandboxing or prevent a provider from reusing hidden conversation state.
- Qualitative ratings require a versioned rubric and calibration against human-reviewed examples.

## References

- ADR 0017: Anthropic Cookbook-style entity/relation extraction.
- Anthropic Claude Cookbook: Knowledge Graph Construction.
