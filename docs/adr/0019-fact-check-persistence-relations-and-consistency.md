# ADR 0019: Fact Check persistence, relation verification and a single package

- Status: Accepted
- Date: 2026-11-29

## Context

Fact Check now has traceable Claims, Entity/Relation extraction, evidence links, credibility ratings, isolated worker contracts, relation-level verification and cross-document consistency checks. The implementation had been split into three npm workspace packages: the domain library, SQLite persistence adapter and Copilot worker adapter.

That split created installation and version-management overhead without creating independent product boundaries. Both adapters are tightly scoped extensions of the same Fact Check capability and should be shipped and versioned together.

## Decisions

### 1. Publish one Fact Check package

Use **one installable package: `@saga/agent-fact-check`**.

Keep implementation boundaries inside that package:

- `src/`: provider-neutral Claim, Evidence, relation, audit, credibility, evaluation and consistency contracts.
- `src/storage/sqlite.ts`: local SQLite ledger revisions and immutable filesystem artifacts.
- `src/workers/copilot.ts`: fresh-session Copilot worker adapter.

The package root exports the complete API. Explicit subpath exports (`/sqlite` and `/copilot-worker`) are also available. Do not create or publish separate Fact Check npm packages for these adapters.

This is a packaging decision, not a reason to merge all code into one file. Keep domain, storage and runtime code in separate modules, and keep adapter dependencies out of domain implementation files.

### 2. Persist audit ledgers and source artifacts

Use Node's built-in `node:sqlite` for local durable storage. SQLite stores metadata, append-only audit revisions and consistency-review revisions; the filesystem stores SHA-256 content-addressed artifact bytes. JSON remains the portable interchange/export format.

A local SQLite store is the first adapter, not a claim that every deployment must use SQLite. Multi-host deployments can provide another repository implementation without changing domain contracts.

### 3. Verify relation assertions independently

An extracted relation is a candidate assertion, not a fact. Relation-specific status and assessment records preserve evidence links, assessor, timestamp, limitations and credibility attribution. A relation verdict must reference passages linked directly to that relation.

### 4. Separate candidate discovery from deterministic consistency checks

Use model-assisted extraction and entity resolution to propose comparable assertions. Use deterministic code for exact normalization, grouping, date-range overlap, scope matching and numeric comparisons. Do not ask a model to invent conflict labels without retaining the compared source assertions.

A consistency finding is a review item, not an automatic verdict. Distinguish contradiction, temporal difference, scope difference, independent corroboration and duplicated upstream sources. Unknown time or scope remains unknown; never silently assume equivalence.

### 5. Execute Copilot workers in fresh sessions

The Copilot worker adapter creates one fresh session per work item, supplies only that item's frozen inputs and explicitly approved context, records model/runtime/input/output provenance, and closes the session after execution. It does not share sibling sessions or ambient conversation history.

The host remains responsible for input loading, permission policy, artifact persistence, prompt construction, retries and scheduling. Tool access is disabled unless a host explicitly supplies an allowlisted session configuration.

### 6. Preserve every conflict and assessment revision

Consistency findings, relation assessments and ledger revisions are append-only. A later review supersedes an earlier one by reference; it does not erase earlier evidence or reviewer decisions.

## Consequences

- Consumers install, pin and upgrade one Fact Check package.
- Domain, SQLite and Copilot implementations remain independently testable modules in one distributable.
- A completed audit can be reconstructed from a durable ledger revision and immutable source artifacts.
- Relation assertions receive explicit supported/partially supported/contradicted/unverifiable/outdated/misleading outcomes.
- Cross-document checks identify candidate conflicts and corroboration without collapsing source history or confusing different time/scope definitions.
- Node.js >=22.13 is required for the built-in SQLite adapter.
- Local SQLite is appropriate for embedded/single-host usage. Multi-host concurrent writes require another repository implementation, such as PostgreSQL, without changing domain contracts.

## Non-goals

- No automatic truth resolution from majority vote.
- No assumption that different URLs imply independent sources.
- No global ontology or large fixed predicate taxonomy.
- No graph database or vector database.
- No mandatory always-on multi-agent orchestration service.