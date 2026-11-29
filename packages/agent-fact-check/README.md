# @saga/agent-fact-check

Provider-neutral domain contracts and deterministic helpers for checking factual claims against traceable evidence, with SQLite persistence and isolated Copilot worker adapters in the same package. This is a small library, not an Agent framework or hosted research service.

## Responsibilities

- Represent source documents, atomic claims, source records and exact evidence passages.
- Link evidence to claims as supporting, contradicting, qualifying or irrelevant.
- Reconstruct material Claim arguments with Toulmin-style grounds, warrant, backing, qualifiers, rebuttals and assumptions.
- Record suspected/substantiated reasoning issues independently from factual verdicts; validate their evidence and search references.
- Store assessments as versionable results with explicit historical/current checking mode.
- Represent citation checks and deterministic numeric checks.
- Validate document audit ledgers deterministically: source-to-Claim coverage, research state, citation checks, evidence locators and numeric provenance.
- Evaluate extraction, verdicts, evidence relations and audit completeness against human-authored cases without inventing a document-wide truth score.
- Calculate common financial/statistical values with explicit tolerances.
- Track search-result discovery, upstream source dependencies and explicit independence state so copied reports are not counted as independent evidence.
- Reject Verdicts whose evidence links point only in the opposite direction, and require explicit reconciliation when a decisive Verdict retains material evidence on both sides.
- Maintain a human-reviewed local Trust Sources directory with immutable content hashes, original provenance and append-only review revisions.
- Select optional adversarial Challenger work for explicit requests or material unresolved risks; random sampling is opt-in and disabled by default.

## Trust Sources and Challenger

`LocalTrustSourceLibrary` stores reviewed source bytes and `metadata.json` sidecars in a host-selected local working directory. Each source has a SHA-256 content hash and append-only human review history; each review explicitly records `reviewerKind: human`. `snapshot()` pins the exact approved review revision; `toEvidenceSource()` creates an ordinary evidence-source record with a `trustSourceRef`. When used, copy `readContent()` bytes into the audit store as a `source_capture` artifact, set `EvidenceSource.artifactId`, and add the matching snapshot to `AuditLedger.trustedSources`. The trust level is a human-assigned reliance label, not a Claim verdict or a way to bypass passage-level verification. See [the local working-directory guide](../../docs/fact-check-trust-sources.md).

The Challenger uses `collectChallengeCandidates()` to identify eligible targets and `collectMaterialChallengeRisks()` to detect unresolved material disputes from current assessments/evidence. Pass returned risks to `selectChallengeTargets({ materialRisks })` to activate the separately recorded `material_risk` trigger. Explicit user requests take priority. Random sampling is supported but disabled by default; the host must opt in and set a rate/cap. An empty `derivedFrom` list does not imply that a source is independent. `challengeQuestionFrontier()` is for challenges that genuinely require prerequisite-aware user decisions, not routine factual searches. Each selected target can be assigned a fresh `challenge` work item. The audit ledger records the selection, decision tree, counter-searches, evidence and challenge outcome. It never changes a Trust Source's human review automatically.

## Entity and relation extraction

The Python subpackage in [`python/`](python/README.md) follows Anthropic's Knowledge Graph Cookbook using Pydantic structured output, Claude `messages.parse()` adapter, post-extraction entity resolution, NetworkX `MultiDiGraph`, JSON snapshots and a gold-set evaluator. Claude is optional; other providers can implement the same adapter contract. Extracted edges are candidate assertions, not verified facts. The Python package is installed independently from `python/` with `pip install -e '.[dev,claude]'`. The architectural decision is recorded in [ADR 0017](../../docs/adr/0017-fact-check-entity-relation-extraction.md).

## Fact-check Skill

The reusable agent workflow is maintained at [skills/fact-check/SKILL.md](../../skills/fact-check/SKILL.md). It follows the portable Agent Skills structure used by OpenAI and Anthropic, with domain references loaded only when relevant:

- Financial and market research
- Scientific papers and empirical studies
- Technology reports and benchmarks
- Evidence assessment and report format

The Skill defines the investigation procedure; this package supplies the stable data contracts and deterministic helpers. Neither depends on the other at runtime.

## Audit ledger validation

The audit snapshot records an input mode: `document`, `standalone_claim` or `comparative_decision`. Standalone questions are frozen as exact text artifacts and use message locators; they do not require invented page metadata. Searches retain returned Source IDs, Sources link back to discovery searches, and lineage distinguishes verified independence, known dependency and unknown provenance. Completed Verdicts require immutable captures for the sources actually used. Comparative decisions keep factual premises separate from value judgements and recommendations.

Credibility ratings are optional annotations. When present, the validator checks their six dimensions, assessor and evidence references. Missing ratings do not block an otherwise traceable completed audit. Ratings remain qualitative evidence-strength assessments, not truth probabilities.


Use `validateAuditLedger` after the Agent has assembled a result and before rendering or persisting it as a completed audit. The validator checks structural traceability and workflow completeness; it does not decide whether a Claim is true. A completed audit requires stable source locators for evidence used by a verdict. Completed numeric checks declare an allow-listed `operation`; the validator recomputes the value from named inputs rather than trusting a model-supplied result.

`AuditLedger.argumentAnalyses` stores append-only Toulmin-style reconstructions. Grounds and backing must resolve to inspected passages already linked to the same Claim; assumptions refer to the canonical `AuditAssumption` records. `ReasoningIssue` records a candidate or confirmed inference/evidence-selection problem with a separate status, materiality, rationale and next checks. It is not a factual verdict. The host can set `ClaimAuditRecord.reasoningReviewRequired` for material Claims; a completed audit then requires the latest analysis to be `complete` or explicitly `not_applicable`. Legacy ledgers remain valid when these optional fields are absent.

Citation resolution, identity, access, integrity, locator and Claim support are separate fields. Optional `relationAssertions` preserve extracted graph edges with Claim/source provenance; `relationEvidenceLinks` attach inspected passages directly to individual relations. Use `relationAssertionsFromGraph()` to import the Python NetworkX JSON export. Only promote graph edges that express a material Claim or are needed for a requested cross-document review. Incidental graph edges remain in the graph snapshot and do not create audit work. Each promoted relation needs its own status and, when terminal, a separate relation verdict. Evidence passages must be linked directly to that relation.

## Relation verification and cross-document consistency

Relation extraction only creates candidate assertions. `RelationAuditRecord` and `RelationVerificationAssessment` track each relation's research state, verdict, evidence, limitations and assessor independently from its source Claim.

`compareCrossDocumentAssertions()` compares already-normalized assertions across documents. It distinguishes corroboration, opposite polarity, numeric and explicitly single-valued categorical disagreement, temporal/scope differences, shared upstream sources and incomplete context. It deliberately does not perform semantic entity matching, predicate inference, currency conversion or truth adjudication. Feed it canonical entity IDs, normalized predicates, explicit units/periods/scopes and source lineage from the host. Findings are review items, not automatic verdicts.

`ConsistencyReviewRun` stores the assertion snapshot, exact source Audit revisions, findings and attributed resolutions. The SQLite adapter pins each review to the source ledger revision hashes.

## Credibility and assessor attribution

The optional `credibilityRatings` field records qualitative evidence strength for Claims, RelationAssertions and entity identity assessments. It keeps source quality, directness, independence, consistency, temporal relevance and scope match separate. Each rating stores its assessor identity, provider/model/prompt or rule version, rationale, evidence/search references, timestamp and rubric version. These levels are not probabilities that a Claim is true. See [ADR 0018](../../docs/adr/0018-fact-check-provenance-credibility-and-workers.md) and the [credibility rubric](../../docs/fact-check-credibility-rubric.md).

## Isolated worker contracts

`createIsolatedWorkPlan()` creates per-chunk, per-Claim, per-relation or per-entity work items. Each has frozen input references and hashes; sibling outputs and mutable shared memory are disabled by default. `validateWorkExecutions()` checks execution coverage, input hashes and output provenance. The Copilot worker adapter is included in this package at `src/workers/copilot.ts` (also exported as `@saga/agent-fact-check/copilot-worker`) and creates a fresh Copilot Session for every work item. The host still owns scheduling, input resolution, prompt construction, permissions, retries, reduction and writing executions back to the ledger. Group ordinary Claims by section/topic; isolate only critical, disputed or adversarial work when separate context improves independence. A blocked or snippet-only source cannot be represented as inspected support. Every material document block must map to Claims or an explicit exclusion/unreadable reason. A completed audit must reference an immutable original-document artifact whose hash matches the frozen snapshot; the host supplies storage and versioned artifact URIs. High-priority Claims require counter-evidence unless it is infeasible. Graph extraction, relation review, credibility ratings, argument analysis and Challenger are conditional capabilities, not default steps for every Claim.

```ts
import { validateAuditLedger } from '@saga/agent-fact-check';

const validation = validateAuditLedger(auditLedger);
if (!validation.valid) {
  // Keep the audit partial and expose validation.issues.
}
```

## Evaluation dataset

A small regression seed set lives in `fixtures/evaluation/cases.json`. Add cases with human-reviewed expected Claim IDs, verdicts, evidence relations and audit validity. Model outputs are supplied separately so the gold set is not overwritten by each run.

```bash
npm test --workspace=@saga/agent-fact-check
npm run evaluate --workspace=@saga/agent-fact-check -- ./observations.json
```

The observation file shape is `{ "observations": [...] }`; each entry uses `FactCheckEvaluationObservation`. Metrics include extraction precision/recall, high-priority omission rate, citation-state accuracy, verdict accuracy, evidence-relation accuracy, reasoning-issue precision/recall/F1 (including false-positive labels) and audit-validation accuracy. Reasoning issue keys use `<claimId>:<reasoningIssueKind>`; omit `goldReasoningIssues` when a case does not evaluate argument quality, and use an empty object when the expected result is that no reasoning issue applies. A metric with no denominator is `null`, not zero. This initial dataset is a regression seed, not a statistically representative benchmark.

## Minimal usage

~~~ts
import { calculateCagr, summarizeEvidenceCoverage } from '@saga/agent-fact-check';

const cagr = calculateCagr(100, 144, 2); // 0.2 = 20%
const coverage = summarizeEvidenceCoverage(claims, assessments, evidenceLinks);
~~~

## Responsibility boundary

The host application owns document parsing (including tables, figures, footnotes and page mapping), OCR, Claim extraction, search providers, source-specific APIs, crawling, citation resolution, agent scheduling, retries, budgets, human review, UI and retention policy. The package supplies a local SQLite + immutable filesystem Artifact adapter in `src/storage/sqlite.ts` (also exported as `@saga/agent-fact-check/sqlite`); use another Repository implementation for multi-host deployments.

This package owns stable domain contracts and pure deterministic helpers. It has no dependency on Copilot SDK, CodeBuddy SDK, LangChain, a search provider, database, embedding model or vector store.

## Semantics that must be preserved

- A Claim is the unit of verification; a document is its container.
- Preserve the exact source quote and document location for every extracted Claim.
- Unverifiable is not contradicted.
- Supported does not mean the source itself is authoritative; source quality and relevance are evaluated separately.
- Evidence count is not independent corroboration. Use source dependency metadata.
- Historical truth and current truth are different checks.
- Assessment confidence describes confidence in the assessment, not a calibrated probability that the Claim is true.
- Forecasts and opinions should not be forced into true/false verdicts.
- Numeric helpers do not infer units, periods, denominators or business definitions. The caller must normalize these first.

## Build and test

~~~bash
npm run build --workspace=@saga/agent-fact-check
npm run typecheck --workspace=@saga/agent-fact-check
npm test --workspace=@saga/agent-fact-check
~~~


## Reproducible real-world regression case

The test suite includes the 29 November 2026 statement “上海市长落马是因为人工智能。” It is split into the office-holder and causal assertions, preserves the missing date/person ambiguity (including the distinct 2006 Chen Liangyu case), imports a candidate causal edge from the graph snapshot, keeps the AI-causation relation **unverifiable** rather than treating missing evidence as proof of falsity, records an insufficient credibility rating and assessor, and persists the complete audit plus immutable source artifacts through the SQLite adapter. The fixture is a regression case, not a live LLM execution; source retrieval and model orchestration remain host responsibilities.


## One package, separate modules

Install and depend on only **`@saga/agent-fact-check`**. The public API exports the domain contracts, validators, consistency checks, SQLite store and Copilot worker from one package. Internally, adapters remain in separate directories so domain logic does not become coupled to storage or runtime implementation details.

~~~ts
import {
  validateAuditLedger,
  compareCrossDocumentAssertions,
  SqliteFactCheckStore,
  CopilotFactCheckWorker,
} from '@saga/agent-fact-check';
~~~

The package requires Node.js >=22.13 for the built-in `node:sqlite` module. The Copilot worker uses Copilot SDK types and accepts the host runtime port; session policy, permissions, scheduling, retries and artifact persistence remain host responsibilities. The subpath exports `@saga/agent-fact-check/sqlite` and `@saga/agent-fact-check/copilot-worker` are available when a consumer prefers explicit module imports.
