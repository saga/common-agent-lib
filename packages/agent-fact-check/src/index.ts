import type { TrustedSourceReference } from './trust-sources.js';

/**
 * Core domain contracts and deterministic helpers for evidence-based fact checking.
 * SQLite and Copilot adapters are exported from isolated modules; the host owns
 * research orchestration, document parsing, tool policy and application workflow.
 */
export type ClaimKind =
  | 'historical_fact' | 'statistical' | 'financial' | 'scientific'
  | 'technical' | 'regulatory' | 'causal' | 'comparative' | 'forecast' | 'opinion';
export type ClaimPriority = 'critical' | 'high' | 'normal' | 'low';
export type Checkability = 'high' | 'medium' | 'low';

export interface DocumentReference {
  documentId: string;
  title: string;
  uri?: string;
  contentHash?: string;
  publishedAt?: string;
  author?: string;
  publisher?: string;
  version?: string;
  language?: string;
  mediaType?: string;
}
export interface SourceLocation {
  page?: number;
  section?: string;
  paragraph?: number;
  table?: string;
  figure?: string;
  /** Stable source-specific locator, e.g. URL fragment, API JSON path or dataset row/field. */
  locator?: string;
  /** Exact source passage, not a model-generated summary. */
  quote: string;
}
export interface ClaimMetric {
  name: string;
  value: number;
  unit?: string;
  period?: string;
  scope?: string;
  denominator?: string;
}
export interface Claim {
  id: string;
  document: DocumentReference;
  text: string;
  normalizedText?: string;
  kind: ClaimKind;
  priority: ClaimPriority;
  checkability: Checkability;
  location: SourceLocation;
  entities: string[];
  metrics?: ClaimMetric[];
  citationMarkers: string[];
  context?: string;
}

export type SourceKind =
  | 'primary' | 'regulatory' | 'audited_financial' | 'peer_reviewed'
  | 'official_statistics' | 'research_organization' | 'industry_report'
  | 'news' | 'technical_documentation' | 'other';
export interface EvidenceSource {
  id: string;
  title: string;
  uri: string;
  publisher?: string;
  authors?: string[];
  sourceKind: SourceKind;
  publishedAt?: string;
  accessedAt: string;
  /** Period or point-in-time described by the evidence. */
  validTime?: string;
  contentHash?: string;
  artifactId?: string;
  language?: string;
  isPrimarySource: boolean;
  /** Known parent/source IDs, to detect copied or dependent evidence. */
  derivedFrom: string[];
  /** Missing status means unknown; an empty derivedFrom list alone never proves independence. */
  lineageStatus?: 'verified_independent' | 'known_dependent' | 'unknown';
  /** Searches that discovered this source; inspected passages still link through sourceId. */
  discoveredBySearchIds?: string[];
  correctionOrRetractionStatus?: 'none_known' | 'corrected' | 'retracted' | 'unknown';
  /** Human-reviewed local source reference; it never bypasses passage-level support checks. */
  trustSourceRef?: TrustedSourceReference;
}
export interface EvidencePassage {
  id: string;
  sourceId: string;
  text: string;
  location?: SourceLocation;
  extractionMethod?: string;
}
export type EvidenceRelation = 'supports' | 'contradicts' | 'qualifies' | 'irrelevant';
export interface ClaimEvidenceLink {
  claimId: string;
  evidencePassageId: string;
  relation: EvidenceRelation;
  rationale: string;
  directness: 'direct' | 'indirect';
  matchedText?: string;
}
export type VerificationVerdict =
  | 'supported' | 'partially_supported' | 'contradicted' | 'unverifiable'
  | 'outdated' | 'misleading' | 'not_a_factual_claim';
export type VerificationMode = 'historical' | 'current';
export interface VerificationAssessment {
  id: string;
  claimId: string;
  verdict: VerificationVerdict;
  summary: string;
  reasoning: string;
  evidencePassageIds: string[];
  limitations: string[];
  /** Why evidence pointing in the opposite direction does not overturn this verdict. */
  evidenceReconciliation?: {
    rationale: string;
    decisiveFactors: string[];
    opposingPassageIds: string[];
  };
  checkedAt: string;
  mode: VerificationMode;
  /** Confidence in the assessment process, not the probability the claim is true. */
  confidence: 'high' | 'medium' | 'low';
  reviewer?: string;
  /** Who produced this verdict; model assessments are not human reviews. */
  actor?: AssessmentActor;
  supersedesAssessmentId?: string;
}
export interface CitationCheck {
  marker: string;
  resolvedSourceId?: string;
  status: 'valid' | 'missing' | 'metadata_mismatch' | 'link_unavailable'
    | 'does_not_support_claim' | 'indirect_citation' | 'unknown';
  note?: string;
}
export type NumericOperation =
  | 'add' | 'subtract' | 'multiply' | 'divide'
  | 'percentage_change' | 'percentage_point_change' | 'cagr';

export interface NumericCheck {
  name: string;
  /** Deterministic operation used to recompute the result from inputs. */
  operation?: NumericOperation;
  reportedValue: number;
  calculatedValue: number;
  absoluteTolerance?: number;
  relativeTolerance?: number;
  unit?: string;
  formula: string;
  inputs: Record<string, number>;
  passed: boolean;
}
export type CredibilityLevel = 'very_high' | 'high' | 'moderate' | 'low' | 'insufficient';
export type AssessmentActorKind = 'human' | 'agent' | 'model' | 'deterministic_rule';
export interface AssessmentActor {
  kind: AssessmentActorKind;
  id: string;
  name: string;
  provider?: string;
  model?: string;
  modelVersion?: string;
  promptVersion?: string;
  ruleVersion?: string;
}
export interface CredibilityDimensions {
  sourceQuality: CredibilityLevel;
  evidenceDirectness: CredibilityLevel;
  independence: CredibilityLevel;
  consistency: CredibilityLevel;
  temporalRelevance: CredibilityLevel;
  scopeMatch: CredibilityLevel;
}
export interface EntityIdentityAssessment {
  id: string;
  canonicalName: string;
  entityType: string;
  aliases: string[];
  sourceMentionRefs: string[];
  graphArtifactId: string;
  status: 'resolved' | 'ambiguous' | 'rejected';
  rationale: string;
  actor: AssessmentActor;
  assessedAt: string;
  evidencePassageIds: string[];
  supersedesAssessmentId?: string;
}
export interface CredibilityRating {
  id: string;
  targetKind: 'claim' | 'relation_assertion' | 'entity_identity';
  targetId: string;
  level: CredibilityLevel;
  dimensions: CredibilityDimensions;
  rationale: string;
  supportingPassageIds: string[];
  contradictingPassageIds: string[];
  searchRecordIds: string[];
  actor: AssessmentActor;
  assessedAt: string;
  rubricVersion: string;
  supersedesRatingId?: string;
  /** A qualitative evidence-strength judgment, not P(claim is true). */
  interpretation: 'evidence_strength_not_truth_probability';
}

export interface EvidenceCoverage {
  totalClaims: number;
  assessedClaims: number;
  byVerdict: Record<VerificationVerdict, number>;
  highPriorityUnverified: string[];
  claimsWithoutEvidence: string[];
}

/** CAGR over a positive number of periods; 0.2 represents 20%. */
export function calculateCagr(beginningValue: number, endingValue: number, periods: number): number {
  assertFinitePositive(beginningValue, 'beginningValue');
  assertFinitePositive(endingValue, 'endingValue');
  assertFinitePositive(periods, 'periods');
  return (endingValue / beginningValue) ** (1 / periods) - 1;
}
/** Percentage change as a decimal. A zero baseline is undefined. */
export function calculatePercentageChange(previousValue: number, currentValue: number): number {
  assertFinite(previousValue, 'previousValue');
  assertFinite(currentValue, 'currentValue');
  if (previousValue === 0) throw new RangeError('previousValue must not be zero.');
  return (currentValue - previousValue) / Math.abs(previousValue);
}
/**
 * Recompute a numeric result from named inputs. This deliberately supports a
 * small allow-list rather than interpreting model-generated formula strings.
 */
export function calculateNumericOperation(
  operation: NumericOperation,
  inputs: Record<string, number>,
): number {
  const required = (...names: string[]) => names.map((name) => {
    const value = inputs[name];
    if (!Number.isFinite(value)) throw new TypeError('Numeric input "' + name + '" must be finite.');
    return value;
  });
  switch (operation) {
    case 'add': {
      const [left, right] = required('left', 'right');
      return left + right;
    }
    case 'subtract': {
      const [left, right] = required('left', 'right');
      return left - right;
    }
    case 'multiply': {
      const [left, right] = required('left', 'right');
      return left * right;
    }
    case 'divide': {
      const [numerator, denominator] = required('numerator', 'denominator');
      if (denominator === 0) throw new RangeError('Numeric denominator must not be zero.');
      return numerator / denominator;
    }
    case 'percentage_change': {
      const [previous, current] = required('previous', 'current');
      return calculatePercentageChange(previous, current);
    }
    case 'percentage_point_change': {
      const [previous, current] = required('previous', 'current');
      return current - previous;
    }
    case 'cagr': {
      const [beginning, ending, periods] = required('beginning', 'ending', 'periods');
      return calculateCagr(beginning, ending, periods);
    }
    default: {
      const exhaustive: never = operation;
      throw new TypeError('Unsupported numeric operation: ' + exhaustive);
    }
  }
}

/** Compares values using explicit absolute and/or relative tolerance. */
export function compareNumericValues(input: {
  reportedValue: number;
  calculatedValue: number;
  absoluteTolerance?: number;
  relativeTolerance?: number;
}): boolean {
  assertFinite(input.reportedValue, 'reportedValue');
  assertFinite(input.calculatedValue, 'calculatedValue');
  const absoluteTolerance = input.absoluteTolerance ?? 0;
  const relativeTolerance = input.relativeTolerance ?? 0;
  assertFiniteNonNegative(absoluteTolerance, 'absoluteTolerance');
  assertFiniteNonNegative(relativeTolerance, 'relativeTolerance');
  const difference = Math.abs(input.reportedValue - input.calculatedValue);
  return difference <= Math.max(absoluteTolerance, Math.abs(input.calculatedValue) * relativeTolerance);
}

/** Coverage is a transparent count, not a document truth score. */
export function summarizeEvidenceCoverage(
  claims: Claim[],
  assessments: VerificationAssessment[],
  links: ClaimEvidenceLink[],
): EvidenceCoverage {
  const byVerdict: EvidenceCoverage['byVerdict'] = {
    supported: 0, partially_supported: 0, contradicted: 0, unverifiable: 0,
    outdated: 0, misleading: 0, not_a_factual_claim: 0,
  };
  const assessmentByClaim = new Map<string, VerificationAssessment>();
  for (const assessment of assessments) assessmentByClaim.set(assessment.claimId, assessment);
  const claimsWithoutEvidence: string[] = [];
  const highPriorityUnverified: string[] = [];
  for (const claim of claims) {
    const assessment = assessmentByClaim.get(claim.id);
    if (assessment) byVerdict[assessment.verdict] += 1;
    const hasEvidence = links.some((link) => link.claimId === claim.id && link.relation !== 'irrelevant');
    if (!hasEvidence) claimsWithoutEvidence.push(claim.id);
    if ((claim.priority === 'critical' || claim.priority === 'high')
      && (!assessment || ['unverifiable', 'contradicted', 'misleading', 'outdated'].includes(assessment.verdict))) {
      highPriorityUnverified.push(claim.id);
    }
  }
  return {
    totalClaims: claims.length,
    assessedClaims: claims.filter((claim) => assessmentByClaim.has(claim.id)).length,
    byVerdict,
    highPriorityUnverified,
    claimsWithoutEvidence,
  };
}

/** Returns known transitive source dependencies; this does not judge source quality. */
export function findSharedEvidenceAncestors(sources: EvidenceSource[]): Map<string, string[]> {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const ancestors = new Map<string, Set<string>>();
  const visit = (id: string, visiting: Set<string>): Set<string> => {
    const known = ancestors.get(id);
    if (known) return known;
    if (visiting.has(id)) return new Set();
    const nextVisiting = new Set(visiting).add(id);
    const result = new Set<string>();
    for (const parentId of byId.get(id)?.derivedFrom ?? []) {
      result.add(parentId);
      for (const ancestor of visit(parentId, nextVisiting)) result.add(ancestor);
    }
    ancestors.set(id, result);
    return result;
  };
  for (const source of sources) visit(source.id, new Set());
  return new Map(sources.map((source) => [source.id, [...(ancestors.get(source.id) ?? [])]]));
}

export interface EvidenceSourceLineage {
  sourceId: string;
  status: 'verified_independent' | 'known_dependent' | 'unknown';
  /** Includes the source itself and all known upstream ancestors. */
  sourceLineageIds: string[];
}

/** Build an explicit lineage view. Absence of a known parent is not proof of independence. */
export function buildEvidenceSourceLineage(sources: EvidenceSource[]): Map<string, EvidenceSourceLineage> {
  const ancestors = findSharedEvidenceAncestors(sources);
  return new Map(sources.map((source) => {
    const status = source.lineageStatus
      ?? (source.derivedFrom.length > 0 ? 'known_dependent' : 'unknown');
    return [source.id, {
      sourceId: source.id,
      status,
      sourceLineageIds: [...new Set([source.id, ...(ancestors.get(source.id) ?? [])])].sort(),
    }] as const;
  }));
}
function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new TypeError(name + ' must be finite.');
}
function assertFinitePositive(value: number, name: string): void {
  assertFinite(value, name);
  if (value <= 0) throw new RangeError(name + ' must be greater than zero.');
}
function assertFiniteNonNegative(value: number, name: string): void {
  assertFinite(value, name);
  if (value < 0) throw new RangeError(name + ' must not be negative.');
}

export * from './audit.js';

export * from './evaluation.js';

export * from './graph.js';

export * from './workers.js';

export * from './consistency.js';

export * from './storage/sqlite.js';

export * from './workers/copilot.js';

export * from './trust-sources.js';
export * from './challenger.js';
export * from './storage/trust-sources.js';
