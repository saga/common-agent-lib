# Fact Check Evidence Credibility Rubric

**Rubric version:** 1.0

This rubric rates the strength of the inspected evidence for a specific Claim, RelationAssertion or entity-identity match. It does not estimate the probability that a proposition is true.

## Rating levels

| Level | Meaning |
|---|---|
| very_high | Direct, authoritative, current and scope-matched evidence; material counter-evidence has been considered; remaining limitations are minor. |
| high | Strong relevant evidence, but one meaningful limitation remains, such as limited independent corroboration or a small scope mismatch. |
| moderate | Some relevant evidence exists, but indirectness, source dependence, temporal gaps or unresolved qualifications materially limit the conclusion. |
| low | Evidence is weak, indirect, stale, poorly matched or materially conflicted. |
| insufficient | No inspected evidence can support a meaningful evidence-strength judgment; searches may be incomplete or sources inaccessible. |

## Dimensions

Rate each dimension separately. Do not average ordinal labels into a numeric score.

| Dimension | What to assess |
|---|---|
| sourceQuality | Authority, competence, primary/secondary status, methodology, transparency, conflicts of interest and correction/retraction state for this claim type. |
| evidenceDirectness | Whether the passage or dataset directly measures/states the proposition, rather than merely repeating an assertion or supporting an adjacent point. |
| independence | Whether apparent corroboration comes from genuinely independent sources. Trace copied reports and common upstream datasets. |
| consistency | Whether the inspected evidence agrees, qualifies or conflicts; preserve material counter-evidence. |
| temporalRelevance | Whether the evidence's valid period and publication date match the time being checked. |
| scopeMatch | Whether geography, population, metric definition, denominator, product version, jurisdiction and qualifiers match. |

Use the same five qualitative levels for each dimension. A rating should explain the most important strengths and limitations in plain language.

## Required attribution

Every rating must retain:
- target kind and stable target ID;
- all six dimension ratings and overall qualitative level;
- rationale;
- supporting and contradicting inspected passage IDs, or completed search record IDs when evidence is insufficient;
- assessor kind and stable identity;
- provider, model/version, prompt version or deterministic rule version where applicable;
- assessment timestamp and rubric version;
- superseded rating ID when a later review revises it.

A model-generated rating is an agent assessment, not an independent human review. Do not label it human verified unless a human actually performed that review.

## Interpretation rules

- unverifiable is a Claim verdict, not a credibility level.
- insufficient means the available evidence basis is inadequate; it does not mean the Claim is false.
- A high-quality source may still fail to support a particular Claim.
- Multiple URLs derived from one source do not establish independence.
- A contradicted Claim can have high evidence strength when strong evidence directly contradicts it.
- Do not let an overall level hide a critical weakness in scope match, temporal relevance or counter-evidence.
- Entity identity confidence concerns whether two mentions refer to the same entity. It does not transfer credibility to statements about that entity.
- Relation credibility is assessed against evidence linked to that exact relation, not merely evidence linked to a broader Claim.

## Calibration

Before using ratings for consequential decisions, maintain a human-reviewed calibration set across source types and Claim categories. Compare assessor agreement by dimension and overall level. Revise the rubric through a new version; never silently reinterpret historical ratings.