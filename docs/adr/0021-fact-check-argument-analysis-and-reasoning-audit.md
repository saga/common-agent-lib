# ADR 0021: Toulmin Argument Analysis and Reasoning Audit

- Status: Accepted
- Date: 2026-11-29

## Context

The Fact Check package already stores atomic Claims, inspected Evidence Passages, Claim-Evidence relations, numeric checks, method reviews, counter-searches and Claim verdicts. It can establish that a source is authentic and that a passage is related to a Claim, but that does not prove the passage logically supports the conclusion.

A report can use correct figures and reliable sources while making an invalid inference: correlation presented as causation, a selected sample generalized to a population, a term changing meaning between premise and conclusion, or a conclusion stated more broadly than the underlying evidence. These errors are not fixed by adding more citations.

The existing `AuditAssumption`, Claim-Evidence Ledger and conditional Challenger provide most of the required primitives. A second parallel reasoning framework or another Agent runtime is unnecessary.

## Decision

### 1. Store a compact Toulmin reconstruction per reviewed Claim

Add an optional, append-only `ClaimArgumentAnalysis` record to the Audit Ledger:

- `groundsPassageIds`: inspected evidence offered as grounds;
- `warrant`: the inference connecting the grounds to the Claim;
- `backingPassageIds`: evidence supporting the warrant;
- `qualifier`: the actual scope, time and confidence limits;
- `rebuttals`: exceptions and counterexamples;
- `alternativeExplanations`: competing explanations;
- `assumptionIds`: references to existing `AuditAssumption` records;
- `completeness`, assessor and timestamp.

Do not duplicate Claim text, evidence content or assumptions in the analysis record. Evidence references must resolve to inspected passages already linked to the same Claim. A new analysis supersedes, rather than silently overwrites, an earlier analysis.

### 2. Record reasoning problems independently from factual verdicts

Add `ReasoningIssue` records with a compact, actionable taxonomy:

- conceptual: equivocation, straw man;
- inferential: hasty generalization, circular reasoning, false cause, weak analogy, missing premise and unsupported warrant;
- structural: slippery slope, false dilemma, overstated qualifier and omitted rebuttal;
- appeal: appeal to authority, emotion or person;
- evidence selection: confirmation bias, cherry-picking, survivorship, availability and anchoring patterns.

Each issue stores its Claim and argument-analysis references, status (`suspected`, `substantiated`, `dismissed`, `addressed`), materiality, rationale, relevant evidence/search references, concrete recommended checks, assessor and timestamp.

A taxonomy match is only a hypothesis. A `suspected` issue must name checks that could confirm or dismiss it. Do not infer an author's mental state; cognitive-bias labels describe observable evidence-selection patterns only.

### 3. Keep argument review opt-in at the Claim gate, but explicit when required

Existing ledgers remain valid because the new fields are optional. The host marks material Claims with `reasoningReviewRequired`. A completed audit then requires a latest argument analysis that is `complete` or explicitly `not_applicable`. This allows a simple directly reported fact to avoid an invented argument while preventing a high-impact causal or comparative Claim from bypassing review.

The package does not automatically require every low-priority Claim to receive a second LLM pass.

### 4. Extend the existing Challenger

A medium/high-materiality `suspected` or `substantiated` reasoning issue can become a Challenger target. The counter-search must refer to the challenged issue and its owning Claim. Challenger outcomes remain separate from factual Claim verdicts; new evidence returns through the ordinary Evidence Ledger and a superseding Claim assessment where appropriate.

Add `argument_analyze` to the generic isolated worker contract. The host controls scheduling, prompt construction, input resolution, model/runtime and persistence.

### 5. Preserve the existing package boundary

The TypeScript package owns contracts and deterministic validation. The Fact Check Skill owns the investigation method. The host owns LLM extraction, searches, orchestration, UI and storage policy. No new database, graph store, provider dependency, mandatory sub-agent layer or separate fallacy service is introduced.

## Consequences

- The audit can show whether evidence supports the argument, not only whether a citation exists.
- A factually true Claim supported by invalid reasoning can be reported as such without being mislabeled false.
- Initial argument reconstruction can generate focused research tasks; post-research review can update the Warrant and rebuttals.
- The Challenger can attack the precise reasoning weakness rather than only re-challenge the entire Claim.
- Old Audit Ledgers remain readable; the new deterministic completion gate applies only when the host explicitly marks a Claim as requiring argument review.

## Non-goals

- No exhaustive catalogue of every named fallacy.
- No automated psychological diagnosis of authors or researchers.
- No inference that a suspected reasoning issue makes the factual Claim false.
- No replacement of causal inference methods, statistical review or domain-specific scientific appraisal with a fallacy label.
