# ADR 0022: Risk-based Fact Check workflow and deterministic validation

- Status: Accepted
- Date: 2026-11-29

## Context

The Fact Check package has accumulated useful specialist capabilities: citation checks, source credibility ratings, entity/relation extraction, relation verification, numeric checks, Toulmin argument analysis, reasoning issue detection, Challenger review and cross-document consistency. The problem is not the existence of these capabilities; it is treating too many of them as mandatory stages for ordinary Claims.

That creates duplicate retrieval and model calls, repeated ratings of the same evidence, unnecessary graph construction and relation audits, and a Challenger pass that can repeat a counter-search already required by high-priority Claim verification. Some checks also trusted model-supplied outputs that the deterministic validator could recompute.

A few correctness gaps also needed fixing: Trust Source validation referenced a map before initialization; entity aliases were not namespaced by type; graph relations inherited every Claim ID from their containing chunk; completed evidence could lack a stable locator; and categorical conflicts for single-valued predicates were missed.

## Decisions

### 1. Use five default responsibility stages

The default Fact Check path is:

1. Freeze input, parse structure, extract and prioritize atomic Claims.
2. Plan research and retrieve cited, primary, independent and counter-evidence in a shared research pass.
3. Inspect sources, capture exact passages and stable locators, and link passages to Claims.
4. Verify the Claim by combining evidence, relevant numeric/method checks and a reasoning review when the conclusion depends on a non-trivial inference.
5. Validate completeness and traceability, then render a Claim-level report.

These are logical responsibilities, not five mandatory model calls. The host can parallelize or combine them where useful. Citation resolution and evidence discovery share retrieval work but retain distinct result states.

### 2. Keep specialist capabilities conditional

- Numeric operations run only when the Claim requires calculation.
- Scientific/methodology review runs for empirical, statistical, causal or benchmark Claims where the study design affects what can be concluded.
- Toulmin analysis is reserved for load-bearing or non-trivial arguments and is completed once after evidence inspection. Directly reported facts may be marked not applicable.
- ReasoningIssue records are created only for concrete suspected or substantiated weaknesses. A reasoning issue never automatically changes the factual verdict.
- Entity Graph extraction runs only when multi-entity relationships affect Claim interpretation or a cross-document question. Incidental graph edges remain navigation context and are not automatically promoted to RelationAssertions.
- CredibilityRating is optional. It is useful for material source conflicts, uncertain independence, meaningful incentives, indirect evidence and uncertain identity, but missing ratings do not block an otherwise traceable audit.
- Challenger runs for explicit user requests or material unresolved risks. Random sampling is disabled by default and requires host opt-in.
- Cross-document consistency runs only when multiple audits/assertions need comparison.

### 3. Remove duplicate research

A cited-source check and a gap-filling evidence search may share a retrieval pass. The Ledger still records resolution, identity, access, integrity, locator and Claim-support outcomes independently.

A completed counter-evidence search satisfies the ordinary high-priority counter-search requirement. Challenger reviews existing inspected passages and completed searches first; it launches another search only for a specific unresolved question or missing counter-source.

### 4. Make completion checks verify actual evidence and calculations

- A completed audit's evidence used for a Verdict must have an exact quote and stable source locator.
- A completed NumericCheck uses a small allow-listed operation and named numeric inputs. The validator recomputes the calculated result before applying the recorded tolerance. Formula text is explanatory, never executable.
- Source credibility ratings remain qualitative and optional; when supplied, their dimensions, actor and evidence references are validated.
- Cross-document categorical conflicts are emitted only when both assertions explicitly mark the predicate as single-valued for the relevant subject/scope/time. Multi-valued predicates must not be reported as conflicts simply because their objects differ.

### 5. Make graph extraction claim-scoped and type-safe

Entity alias keys include entity type as well as surface name. A same-name endpoint with more than one possible type must carry an explicit type.

The extraction prompt receives only relevant material Claims. Each relation promoted into the Audit Ledger must identify the Claim IDs it actually expresses and retain an exact source quote and deterministic quote offsets. A chunk's full Claim list is not copied to every edge. Edges without a Claim mapping and exact source provenance remain in the graph snapshot only.

### 6. Reduce worker and Challenger overhead

Ordinary Claims may be grouped by document section or topic when they share research context. Use fresh isolated sessions for critical Claims, material disagreements and Challenger tasks where independent context matters. This is a host orchestration policy; the package remains a worker contract and adapter library, not a mandatory Agent-per-Claim engine.

A prerequisite-linked Challenger question tree is used only when the challenge has user decisions or assumptions that need answers. Factual research stays with the Agent.

## Consequences

- Ordinary Fact Check runs use fewer mandatory model calls and less duplicated retrieval.
- Specialist checks remain available where they can materially improve the verdict.
- Completed verdicts have stronger source and numeric traceability.
- Graph relationships preserve entity type, exact source provenance and precise Claim association.
- Old records that lack newly required evidence locators or deterministic numeric operations may need a migration/re-audit before they can be revalidated as newly completed audits. Historical immutable revisions remain intact.

## Non-goals

- No removal of graph, Trust Sources, credibility, Toulmin, ReasoningIssue or Challenger capabilities.
- No one-size-fits-all numeric scoring of sources or Claims.
- No mandatory second Agent pass for every Claim.
- No full workflow engine or Agent runtime in the domain package.
- No automatic truth adjudication from graph structure or cross-document majority.
