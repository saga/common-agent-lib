# @saga/agent-fact-check

Provider-neutral domain contracts and deterministic helpers for checking factual claims against traceable evidence. This is a small library, not an Agent framework or hosted research service.

## Responsibilities

- Represent source documents, atomic claims, source records and exact evidence passages.
- Link evidence to claims as supporting, contradicting, qualifying or irrelevant.
- Store assessments as versionable results with explicit historical/current checking mode.
- Represent citation checks and deterministic numeric checks.
- Summarize evidence coverage without inventing a document-wide truth score.
- Calculate common financial/statistical values with explicit tolerances.
- Track source dependencies so copied reports are not counted as independent evidence.

## Fact-check Skill

The reusable agent workflow is maintained at [skills/fact-check/SKILL.md](../../skills/fact-check/SKILL.md). It follows the portable Agent Skills structure used by OpenAI and Anthropic, with domain references loaded only when relevant:

- Financial and market research
- Scientific papers and empirical studies
- Technology reports and benchmarks
- Evidence assessment and report format

The Skill defines the investigation procedure; this package supplies the stable data contracts and deterministic helpers. Neither depends on the other at runtime.

## Minimal usage

~~~ts
import { calculateCagr, summarizeEvidenceCoverage } from '@saga/agent-fact-check';

const cagr = calculateCagr(100, 144, 2); // 0.2 = 20%
const coverage = summarizeEvidenceCoverage(claims, assessments, evidenceLinks);
~~~

## Responsibility boundary

The host application owns document parsing (including tables, figures, footnotes and page mapping), OCR, Claim extraction, search providers, source-specific APIs, crawling, citation resolution, agent orchestration, retries, budgets, human review, persistence, UI and audit retention.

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
