# ADR 0019: Persistent Fact Check artifacts, relation verification and cross-document consistency

- Status: Accepted
- Date: 2026-11-29

## Context

The Fact Check domain now has traceable Claims, Entity/Relation extraction, evidence links, credibility ratings and isolated worker contracts. The remaining gap is operational: the ledger and source artifacts need durable storage; relation assertions need their own verdict lifecycle; and assertions repeated across documents need deterministic conflict detection without silently deciding which source is correct.

## Decisions

### 1. Keep the domain package provider- and storage-neutral

Keep `@saga/agent-fact-check` focused on contracts and deterministic functions. Implement local durable storage in a separate `@saga/agent-fact-check-store-sqlite` adapter using Node's built-in `node:sqlite`; do not add SQLite imports to the domain package.

Store append-only ledger revisions and immutable content-addressed artifacts. SQLite stores metadata and serialized ledger revisions; the filesystem stores artifact bytes. JSON remains the portable interchange/export format. A local SQLite adapter is the first implementation, not a claim that all deployments must use SQLite.

### 2. Verify relation assertions independently

An extracted relation is a candidate assertion, not a fact. Add relation-specific status and assessment records, with the same evidence-link, assessor, timestamp, limitations and credibility attribution principles used for Claims. A relation verdict must cite passages linked directly to that relation.

### 3. Separate candidate discovery from deterministic consistency checks

Use model-assisted extraction/entity resolution to propose comparable assertions. Use deterministic code for exact normalization, grouping, date-range overlap, scope matching and numeric comparisons. Do not ask a model to invent conflict labels without retaining the compared source assertions.

A consistency finding is a review item, not an automatic verdict. Distinguish:
- contradiction: same subject/predicate/object and overlapping time/scope, but incompatible polarity or values;
- temporal difference: non-overlapping validity periods; not a contradiction by itself;
- scope difference: different populations/geographies/denominators; not comparable unless scope equivalence is established;
- corroboration: independent documents support the same normalized assertion;
- source duplication: documents derive from the same upstream source and are not independent corroboration.

Unknown time or scope must remain unknown; do not silently assume equivalence.

### 4. Execute Copilot workers in fresh sessions

Provide a Copilot SDK adapter that creates one fresh session per work item, supplies only that item's frozen inputs and explicitly approved context, records model/runtime/input/output provenance, and closes the session after execution. It does not share sibling sessions or ambient conversation history.

The host remains responsible for input loading, permission policy, artifact persistence, prompt construction, retries and scheduling. Tool access is disabled unless a host explicitly supplies an allowlisted session configuration.

### 5. Preserve every conflict and assessment revision

Consistency findings, relation assessments and ledger revisions are append-only. A later review supersedes an earlier one by reference; it does not erase the earlier evidence or reviewer decision.

## Consequences

- A completed audit can be reopened and reconstructed from a durable ledger revision and immutable source artifacts.
- Relation assertions receive explicit supported/partially supported/contradicted/unverifiable/outdated/misleading outcomes.
- Cross-document checks identify candidate conflicts and corroboration without collapsing source history or confusing different time/scope definitions.
- The domain package remains usable without SQLite or Copilot.
- Local SQLite is appropriate for embedded/single-host usage. Multi-host concurrent writes require a different repository adapter, such as PostgreSQL, without changing domain contracts.

## Non-goals

- No automatic truth resolution from majority vote.
- No assumption that different URLs imply independent sources.
- No global ontology or large fixed predicate taxonomy.
- No graph database or vector database.
- No mandatory always-on multi-agent orchestration service.
