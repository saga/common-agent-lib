# Audit ledger, completeness and execution protocol

This reference combines three useful practices: document-level mechanical checks, modular claim verification, and an auditable research ledger. It is an execution protocol for the host Agent, not a new runtime or mandatory storage schema.

## 1. Freeze the input before checking it

Select the input mode first:
- `document`: preserve the supplied document and its parser/source map.
- `standalone_claim`: preserve the exact user text as a text artifact; use the conversation/message locator when available. Do not fabricate page/paragraph metadata.
- `comparative_decision`: preserve the exact question and capture the options, market, currency, configuration and check date as audit context. Map factual premises to Claims; keep the recommendation separate from factual verdicts.

All modes require a frozen input hash and immutable artifact reference for a completed audit. Only document mode requires page/table/figure coverage. For standalone and comparative inputs, cover the exact supplied text and mark only genuine non-claim portions as excluded.

At the start of an audit, preserve:
- the original input and its source URI/path;
- a content hash of the exact bytes or canonical extracted text;
- document title, language, version and reference date when known;
- the extraction method and parser version;
- a stable sequence of paragraphs or content blocks;
- source-to-text locators such as page, section, table, figure and paragraph.

Do not silently replace the frozen input after research begins. If the document changes, create a new audit revision and retain the relationship to the prior revision. A URL is not a stable document identity: record the fetched version, retrieval time and content hash.

For PDFs and other structured documents, retain table and figure blocks separately from prose. Mark OCR, table extraction and reading-order uncertainty. An unreadable block is an extraction gap, not an empty block.

## 2. Inventory the document before judging it

Build a coverage map from every content block to:
- one or more Claim IDs; or
- an explicit exclusion reason, such as heading, navigation, pure opinion, recommendation, duplicate, bibliography container, unreadable content or out-of-scope material.

Do not equate check-worthiness with permission to discard. Vague, subjective or low-priority statements may be marked not checkable or low priority, but remain visible in the inventory. The omission pass must look for claims that the first extraction missed, especially numbers, dates, quotations, superlatives, causal language, legal status and current deployment claims.

For each Claim preserve exact wording and source location. A normalized version may clarify references or make a query easier to formulate, but must not strengthen, narrow or remove qualifiers from the original.

## 3. Prioritize work without hiding unfinished claims

Assign priority from materiality and consequence, not from how easy a claim is to search:
- critical: error could cause serious legal, financial, safety or reputational harm;
- high: central conclusion, important number, causal claim, regulatory status or current product capability;
- medium: material supporting statement;
- low: peripheral or stable background detail.

Check-worthiness and priority are different. A claim can be important but difficult to verify. A low-priority claim can still be checkable. Use priority to allocate research depth and review effort; never let a filter silently remove claims from the report.

Use five default stages:

1. **Freeze and extract:** preserve the input, source map and exact Claim wording; atomize and prioritize material Claims.
2. **Plan and retrieve:** combine cited-source inspection, original-source retrieval and targeted independent/counter-evidence searches in one research pass. Keep citation identity/access/integrity results separate from Claim support.
3. **Inspect and link:** retain exact passages, stable locators and source lineage; link each passage to the Claims it actually bears on.
4. **Verify:** assign Claim verdicts from the combined evidence. Run deterministic arithmetic, methodology review and Toulmin reasoning only when the Claim type or evidence gap calls for them.
5. **Validate and report:** run the omission/completeness pass and deterministic Ledger Validator; keep the result partial when material work remains.

These are responsibility stages, not mandatory Agent or model calls. Citation checking and evidence discovery can share a fetch/search operation. Graph extraction, credibility ratings, relation-specific research, argument analysis, Challenger and cross-document consistency are conditional branches, not default stages. Reuse completed searches and inspected evidence rather than repeating a search to satisfy another named check.

## 4. Keep citation checks as separate states

Never collapse these questions into a single citation boolean:

1. **Resolution:** Did the URL, DOI or identifier resolve?
2. **Identity:** Is the returned work the cited work (author, title, date, version, DOI)?
3. **Access:** Could the relevant content actually be inspected?
4. **Integrity:** Is the source current, corrected, superseded or retracted?
5. **Locator:** Does the cited page, section, table or figure exist and identify the relevant passage?
6. **Support:** Does that passage support the attached Claim, including its scope, date, unit and qualifiers?

Use distinct outcomes for dead/not-found, redirect-to-wrong-work, blocked/paywalled/captcha, metadata mismatch, abstract-only, snippet-only, full-text inspected and support assessment. A bot wall or parser failure is not evidence that a source was fabricated. A live URL is not evidence that the citation is correct. A correct bibliographic record is not evidence that it supports the claim.

When the source cannot be inspected, keep support unresolved and record the access limitation. Do not turn a fetch error into a negative factual verdict.

## 5. Record research as an audit ledger

For each search, record:
- stable search ID and linked Claim IDs;
- exact query, search surface/provider and language;
- run time, status and concise result note;
- returned Source IDs, including discovery leads that were not opened;
- whether the result was only a discovery lead or was opened and inspected.

Each Source links back to the searches that discovered it. Track lineage as verified independent, known dependent or unknown. Never infer independence from a missing `derivedFrom` entry; derivative reports must retain their common upstream Source ID.

For each source, record:
- stable source ID, canonical URL and title;
- publisher/author, source type and publication date;
- access time, access status and period covered;
- version/content hash where available;
- exact inspected passage and locator;
- known upstream source or shared dataset;
- limitations and extraction warnings.

For each Claim-Evidence link, record:
- Claim ID and source/passage ID;
- supports, contradicts, qualifies or irrelevant;
- exact excerpt and precise locator;
- directness (direct statement, data-derived, or inference);
- short rationale and unresolved limitations.

The ledger must make it possible to answer: what was checked, what was not checked, which source was actually read, what evidence supports the verdict, and why the research stopped.

## 6. Treat completion as a validated state

A Claim is not complete merely because it has a verdict string. At minimum, validate:
- every Claim points to an existing document block;
- every material block has Claim links or a justified exclusion;
- every researched Claim has a rationale and an explicit research status;
- every evidence link points to an existing source and a real inspected passage;
- every source used by a completed verdict has an immutable `source_capture` artifact and matching content hash;
- every source locator is meaningful for its source type;
- every cited source has separate resolution, identity, access and support results;
- every numerical finding records inputs, units, formula, output and tolerance;
- every high-priority Claim has a counter-evidence search or a recorded reason it was not feasible;
- no blocked, snippet-only or abstract-only source is represented as full-text inspection;
- no unfinished Claim is represented as completed.

Useful research states include not_started, in_progress, completed, blocked_access, no_relevant_evidence and conflicting_evidence. These are workflow states, not truth verdicts. Keep them separate from the final Claim verdict.

A partial audit must remain visibly partial. Report completed and remaining counts, extraction gaps, blocked sources and the reason work stopped. Do not show a completed-audit score for partial work.

## 7. Recompute internal numbers independently

Check more than whether a cited number is plausible. Recalculate values that the document derives from its own content:
- totals and subtotals;
- percentages and percentage-point changes;
- ratios, shares and weighted averages;
- CAGR and period-to-period changes;
- repeated figures carried across sections;
- table totals versus prose summaries;
- units, currencies, periods and denominators.

Use deterministic code. Preserve the formula, source inputs, units, precision and tolerance. A mismatch is a document consistency finding; it does not by itself prove that the source data or the underlying real-world claim is false.

## 8. Keep the final report honest

Present per-Claim findings and a document-level coverage summary. Separate:
- claims extracted;
- claims researched;
- claims with inspected evidence;
- claims with unresolved access or conflicting sources;
- citation identity/support failures;
- arithmetic and consistency findings;
- extraction omissions or unreadable content.

Do not create a weighted “truth score” or “reliability percentage”. Fixed weights can hide the fact that claims are selected non-randomly, evidence quality is domain-specific, and unresolved claims are not necessarily false. If a host needs operational metrics, expose the underlying counts and define the denominator; do not label them as truth.

A shareable report or permalink should identify the exact audit revision and input hash. Retention, access control and deletion are host-application responsibilities; do not assume that a third-party service's retention policy is suitable for sensitive reports.

## 9. Lessons to adopt—and limits

Adopt:
- Stipple's separation of source resolution, source support and internal arithmetic, plus its explicit coverage-not-truth framing;
- Loki's modular decomposition, check-worthiness assessment, query generation, evidence retrieval and per-evidence stance evaluation;
- article-fact-check's frozen input, paragraph-to-claim inventory, exact locators, explicit incomplete states and deterministic ledger validation.

Do not copy blindly:
- Do not make a single score the headline result.
- Do not discard claims merely because a check-worthiness model ranks them low.
- Do not make one search provider, one LLM or one prompt format part of the domain contract.
- Do not use `eval` or execute model-generated code to parse structured output; parse JSON and validate it against a schema.
- Do not introduce a mandatory multi-agent workflow for ordinary audits. Parallel batches are optional and require stable IDs, isolated outputs, merge validation and a final consistency pass.
- Do not turn an audit ledger into a large generic workflow engine. Keep the host storage schema as small as the actual product needs.


## Trust Sources and Challenger records

When an EvidenceSource comes from the local human-reviewed Trust Sources library:
- include the exact approved `TrustSourceSnapshot` in `AuditLedger.trustedSources`;
- retain the EvidenceSource `trustSourceRef` with source ID, content hash, review revision and metadata hash;
- require the source bytes, snapshot and EvidenceSource to agree. A later review or revocation does not rewrite this audit-time snapshot.

When a Challenger decision is made, persist `challengeSelection` even when no target was selected. Random sampling is disabled by default; a host must explicitly configure a non-zero rate or honor a user request. Record the trigger, stable sampling key, rate, per-target sample value and selection result. Each selected target needs its own `ChallengeAssessment`, including only the question dependencies that are needed, existing/new counter searches, inspected passages, outcome, limitations and actor provenance.

A completed audit cannot leave a selected challenge open or blocked. `unresolved` is still a completed challenge only when counter-searches ran and the remaining unknowns are explicit. A challenge outcome is not a Claim verdict and cannot mutate a human Trust Source review.


A completed audit with an explicit input mode retains a Challenger selection decision, even when nothing ran. The trigger distinguishes `user_requested`, `random_sample`, `not_selected` and `disabled_by_user`. Store the stable sampling key, sample rate, random-target cap and per-target sample value; the validator recomputes these values and checks the selected set. A deliberate user opt-out must never be represented as a random pass with no hits.
