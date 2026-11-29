# ADR 0020: Human-reviewed Trust Sources and conditional Challenger

- Status: Accepted
- Date: 2026-11-29

## Context

Fact Check currently discovers sources during research and records source quality relative to each Claim. Some users also maintain a small, deliberate collection of primary documents and references that they have personally inspected and want to make available across audits.

There is a risk in treating such a collection as a source of truth: a source can be authentic yet out of scope, outdated, incomplete or silent about a particular claim. A high trust label must not override passage-level evidence matching or contradictory observations.

A second need is occasional adversarial review. Rechecking every claim with a second model would increase latency and cost. The review should be explicitly requested or sampled, and it should challenge sources, assumptions, axioms, expert claims and certainty-heavy statements without turning every ordinary audit into a prolonged interview.

The design takes the useful mechanics of the referenced [grilling skill](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md): a prerequisite-linked decision tree, a frontier of questions answerable now, and round-based progression. Fact retrieval remains the Agent's responsibility; questions that require human intent or judgment go to the user.

## Decisions

### 1. Keep Trust Sources local and human-approved

Use a host-selected local working directory. Each Trust Source is stored as:

```text
trust-sources/
└── sources/<source-id>/
    ├── content
    └── metadata.json
```

The local library stores exact content bytes and a SHA-256 hash. The metadata preserves title, original URL, author, publisher, original publication/update timestamps, local acquisition time, file/media details, source kind, scope, tags, dependencies and review history.

A source is added as approved only after a human review. The review records `reviewerKind: human`, reviewer identity, timestamp, rationale and one of three human-defined reliance levels:

- `unquestionable` — 毋需置疑;
- `very_high` — 非常高;
- `reference` — 供参考.

These labels describe human reliance, not evidence probability or truth status. No label exempts the source from scope, date, integrity, passage support or contradiction checks.

### 2. Preserve review revisions and audit-time snapshots

Content bytes are immutable. A content correction is a new source entry with a new ID. Trust-level changes and revocations append a review revision rather than overwrite prior review history.

When a Trust Source is used, its exact approved review revision is copied into the Audit Ledger as a metadata snapshot, and its exact bytes are copied into the audit's immutable `source_capture` artifact store. The corresponding EvidenceSource stores an `artifactId` and a `trustSourceRef` containing source ID, content hash, review revision and metadata hash. This preserves historical audit context if the local source is later moved, reviewed, downgraded or revoked.

The library is a local filesystem adapter; SQLite continues to persist the Audit Ledger and its revisions. No new network database, vector store or hosted synchronization service is introduced.

### 3. Treat trust as a retrieval preference, not a truth override

Trust Sources receive priority as source candidates but still participate in ordinary Claim-Evidence and Relation-Evidence matching. A source's trust level is separate from its source kind, evidence credibility and Claim verdict.

`reference` sources provide context and research leads but should not ordinarily be the sole basis for a material factual verdict. A government, standards-body or vendor source is authoritative only for the subject and scope it can directly establish.

The library never fetches the original URL automatically. It retains the link for provenance; the local reviewed bytes remain the version used by the audit.

### 4. Add an optional, isolated Challenger

The Challenger is a distinct work kind and assessment, not another truth-verdict field.

Activation is either:
- explicit user request (challenge, grill, stress test, red team, falsify, etc.); or
- stable pseudo-random target sampling, default 10% of eligible targets and at most three random targets per audit.

The selection decision, sampling key/rate, random-target cap, per-target sample value and trigger are persisted. The trigger distinguishes `user_requested`, `random_sample`, `not_selected` and `disabled_by_user`. A zero random-sampling rate disables only the sampled path; explicit requests still run unless the user explicitly opts out. The validator recomputes sample values and verifies the selected set against the recorded policy.

Eligible targets are Trust Sources actually used, explicit assumptions/axioms, expert assertions, certainty-heavy Claims, important causal Claims and material relations. A fresh isolated worker receives the target's frozen source material and metadata without sibling Challenger output or the primary verifier's verdict/rationale. It builds a countercase and performs counter-evidence research.

### 5. Use a prerequisite-linked question frontier

Represent challenge questions as a directed dependency tree. Each round exposes only open questions whose prerequisites have been answered or researched.

- The Agent resolves factual questions using tools; it does not ask users to retrieve facts.
- Questions about assumptions, preferences and decisions go to the user with a recommended answer. “Yes” accepts the recommendation.
- Ask one frontier round at a time. Do not ask dependent questions prematurely.
- Deferred questions retain an explicit reason.

Challenge outcomes are `withstood`, `weakened`, `refuted` and `unresolved`. Outcomes are separate from Claim verdicts. Newly inspected evidence must be linked through the ordinary evidence ledger and may lead to a superseding Claim assessment. A Challenger cannot automatically modify a human Trust Source review; a human review revision is required.

### 6. Keep the runtime boundary provider-neutral

The package provides:
- `LocalTrustSourceLibrary` for local content, metadata, hashing, review revisions and snapshots;
- `selectChallengeTargets()` for explicit/random activation;
- `challengeQuestionFrontier()` and `validateChallengeQuestionTree()` for the question dependency workflow;
- `challenge` work-item and Audit Ledger contracts with deterministic validation.

The host owns the directory location, access controls, human approval UI, parser, challenge prompt, search calls, scheduling, retries and user interaction. The existing Copilot Worker can execute the new `challenge` work kind in a fresh session; no separate runtime or provider-specific Challenger package is needed.

## Consequences

- Human-curated primary materials can be reused locally without sending source bytes to a cloud service.
- Every use points to the precise content hash and approved review revision.
- “Unquestionable” is recorded faithfully as a user label but cannot bypass ordinary evidence checks.
- Challenge cost is controlled by explicit activation or reproducible sampling.
- Challenges remain attributable, testable and separate from the underlying factual verdict.
- The local package requires Node.js >=22.13, consistent with its existing filesystem and SQLite adapters.

## Non-goals

- No automatic promotion of web search results into Trust Sources.
- No universal source trust score or probability conversion.
- No automatic trust-level downgrade or revocation by a model.
- No mandatory Challenger pass on every audit.
- No continuous user interrogation when the user did not request a challenge.
- No hosted Trust Source database, automatic URL refresh, vector database or global ontology.
