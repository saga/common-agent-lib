# Evidence and reporting reference

## Claim quality

A useful claim is a proposition that can be evaluated against observations or a defined body of evidence. Keep the source quotation intact. A normalized claim may clarify pronouns or split clauses, but must not remove qualifiers or change the scope.

Separate:
- observation: what was measured or reported;
- interpretation: what the author thinks it means;
- causal explanation: why it happened;
- recommendation: what should be done;
- forecast: what may happen;
- opinion/value judgment: what the author considers good, bad or important.

Only the first categories are directly fact-checkable. Interpretations, causal explanations and recommendations still need their reasoning and assumptions examined.

## Evidence passage record

For each passage retain:
- stable source ID and canonical URL;
- publisher/author and source type;
- publication date, access date and period covered;
- version, content hash and correction/retraction state when available;
- exact text or data excerpt;
- page, section, paragraph, table, figure or dataset field;
- extraction method and any fidelity warning;
- upstream source/dependency IDs;
- claims to which the passage was matched.

Never fabricate a quotation from a summary. If only an abstract or snippet is available, label the limitation.

For citations, retain separate results rather than one `valid` flag:

| Check | Example outcomes | What it establishes |
| --- | --- | --- |
| Resolution | resolved / redirect / dead / not found | Whether the identifier or URL leads somewhere |
| Identity | exact match / metadata mismatch / wrong work | Whether it is the work the document cites |
| Access | full text / official record / abstract only / snippet only / blocked / paywalled | What content was actually inspected |
| Integrity | current / corrected / superseded / retracted / unknown | Whether the inspected version has a known status issue |
| Locator | located / locator mismatch / unavailable | Whether the cited page, table or section can be identified |
| Claim support | supports / contradicts / qualifies / irrelevant / unresolved | Whether inspected content bears on the attached Claim |

A blocked source is not a fabricated source. A resolved URL is not a verified citation. A metadata match is not claim support. Keep access limitations visible and leave the support assessment unresolved when the relevant content was not inspected.

## Relation versus verdict

Evidence relations describe one passage's relationship to one claim. Verdicts describe the combined assessment of all relevant evidence. One supporting passage does not automatically make a claim supported; one contradictory passage does not automatically make it contradicted.

A source can qualify a claim without disproving it. Conflicting evidence should be explained in terms of method, date, population, metric definition and source lineage.

## Source quality is claim-relative

Examples:
- A regulator's rule text is strong evidence of what the rule says, but not proof of its economic effect.
- An audited annual report is strong evidence of reported financial figures, but not proof that management's forecast will occur.
- A peer-reviewed paper is a citable research output, not a guarantee that its methods or conclusions are sound.
- Vendor documentation establishes vendor-described functionality, not comparative performance.
- A benchmark is useful only when hardware, software versions, dataset, workload, configuration and measurement procedure are disclosed and comparable.

Avoid a single universal source score unless the scoring dimensions, intended use and limitations are explicit. Prefer explaining source strengths and weaknesses in plain language.

## Suggested claim-level output

| Field | Content |
| --- | --- |
| Claim ID / priority | Stable ID and materiality |
| Original wording | Exact quote |
| Location | Page, section, table or figure |
| Normalized claim | Atomic proposition |
| Verdict | Supported / partially supported / contradicted / unverifiable / outdated / misleading / not a factual claim |
| Rationale | What the evidence establishes and what it does not |
| Supporting evidence | Passage, source, date and location |
| Contradicting / qualifying evidence | Passage, source, date and location |
| Citation status | Existence, metadata and support are separate |
| Numeric / method check | Formula, inputs, output or methodological limitation |
| Limitations | Missing data, access, scope or uncertainty |
| Suggested correction | Wording that the evidence can actually support |

## Document-level summary

Report:
- total material claims extracted;
- claims assessed;
- verdict counts;
- high-priority claims that remain unverifiable or contradicted;
- claims with no relevant evidence;
- citation failures;
- numeric inconsistencies;
- extraction gaps and inaccessible sources.

Do not calculate a document truth percentage. Claim selection and assessment coverage are not a random sample of all document statements, so such a percentage would imply statistical meaning it does not have.


## Human-reviewed source libraries

A locally approved source is a provenance and retrieval hint, not a truth verdict. Preserve its original bytes and metadata, including the canonical link, author/publisher, original publication timestamp, acquisition time, content hash, scope, human reviewer, review time, rationale and trust level. Use the exact source revision that was reviewed. A later correction, revocation or re-review creates a new revision and must not rewrite prior audits.

The source-level labels (unquestionable, very high, reference only) express human intent about default reliance. They are not calibrated probabilities and do not establish that every passage supports every Claim. Claim-relative directness, scope, temporal relevance, independence and contradiction checks still apply. “Reference only” can orient research but should not be the sole basis for a material factual verdict.

## Adversarial review

A challenge is a separate review of a Claim, assumption, relation or trusted source. It asks for a plausible disconfirming explanation and then tries to find evidence for it. Do not confuse a list of objections with a completed challenge: record the actual counter-searches, inspected passages, questions, limitations and outcome.

Use the outcomes withstood, weakened, refuted and unresolved. “Unresolved” is not a failure to be hidden; it means the attempt did not establish whether the challenged target survives. A challenge can add evidence and trigger a new Claim assessment, but it cannot silently change a human Trust Source review.
