export type EvaluationCategory =
  | 'citation' | 'claim_support' | 'extraction' | 'numeric'
  | 'counter_evidence' | 'source_lineage' | 'temporal'
  | 'scientific_method' | 'audit_completeness' | 'comparative_decision' | 'reasoning_audit';

export interface FactCheckEvaluationCase {
  id: string;
  category: EvaluationCategory;
  description: string;
  goldClaimIds: string[];
  highPriorityClaimIds?: string[];
  goldVerdicts?: Record<string, string>;
  goldEvidenceRelations?: Record<string, string>;
  goldCitationStates?: Record<string, string>;
  /** Source ID -> expected lineage state: verified_independent, known_dependent or unknown. */
  goldSourceLineage?: Record<string, string>;
  /** Stable key: <claimId>:<reasoningIssueKind>; value is the final issue status. */
  goldReasoningIssues?: Record<string, string>;
  expectedAuditValid?: boolean;
}
export interface FactCheckEvaluationObservation {
  caseId: string;
  predictedClaimIds: string[];
  predictedVerdicts?: Record<string, string>;
  predictedEvidenceRelations?: Record<string, string>;
  predictedCitationStates?: Record<string, string>;
  /** Source ID -> observed lineage state, using the same values as goldSourceLineage. */
  predictedSourceLineage?: Record<string, string>;
  /** Same stable <claimId>:<reasoningIssueKind> key used by the gold case. */
  predictedReasoningIssues?: Record<string, string>;
  auditValid?: boolean;
}
export interface RatioMetric {
  numerator: number;
  denominator: number;
  value: number | null;
}
export interface EvaluationMetrics {
  claimExtraction: { precision: RatioMetric; recall: RatioMetric; f1: number | null };
  highPriorityOmissionRate: RatioMetric;
  verdictAccuracy: RatioMetric;
  evidenceRelationAccuracy: RatioMetric;
  citationStateAccuracy: RatioMetric;
  sourceLineageAccuracy: RatioMetric;
  reasoningIssueDetection: { precision: RatioMetric; recall: RatioMetric; f1: number | null };
  auditValidationAccuracy: RatioMetric;
  caseCount: number;
}
export interface EvaluationReport {
  overall: EvaluationMetrics;
  byCategory: Partial<Record<EvaluationCategory, EvaluationMetrics>>;
  failures: Array<{ caseId: string; category: EvaluationCategory; check: string; expected: string; actual: string }>;
}

function ratio(numerator: number, denominator: number): RatioMetric {
  return { numerator, denominator, value: denominator === 0 ? null : numerator / denominator };
}
function f1(precision: RatioMetric, recall: RatioMetric): number | null {
  if (precision.value === null || recall.value === null) return null;
  const sum = precision.value + recall.value;
  return sum === 0 ? 0 : (2 * precision.value * recall.value) / sum;
}
function evaluateGroup(
  cases: FactCheckEvaluationCase[],
  observations: Map<string, FactCheckEvaluationObservation>,
  failures: EvaluationReport['failures'],
): EvaluationMetrics {
  let tp = 0, predicted = 0, gold = 0;
  let highPriorityMissed = 0, highPriorityTotal = 0;
  let verdictCorrect = 0, verdictTotal = 0;
  let relationCorrect = 0, relationTotal = 0;
  let citationCorrect = 0, citationTotal = 0;
  let lineageCorrect = 0, lineageTotal = 0;
  let reasoningCorrect = 0, reasoningPredicted = 0, reasoningGold = 0;
  let auditCorrect = 0, auditTotal = 0;
  for (const item of cases) {
    const actual = observations.get(item.id);
    if (!actual) {
      failures.push({ caseId: item.id, category: item.category, check: 'observation', expected: 'present', actual: 'missing' });
      gold += item.goldClaimIds.length;
      highPriorityTotal += item.highPriorityClaimIds?.length ?? 0;
      highPriorityMissed += item.highPriorityClaimIds?.length ?? 0;
      verdictTotal += Object.keys(item.goldVerdicts ?? {}).length;
      relationTotal += Object.keys(item.goldEvidenceRelations ?? {}).length;
      citationTotal += Object.keys(item.goldCitationStates ?? {}).length;
      lineageTotal += Object.keys(item.goldSourceLineage ?? {}).length;
      if (item.goldReasoningIssues !== undefined) reasoningGold += Object.keys(item.goldReasoningIssues).length;
      if (item.expectedAuditValid !== undefined) auditTotal += 1;
      continue;
    }
    const goldSet = new Set(item.goldClaimIds);
    const actualSet = new Set(actual.predictedClaimIds);
    const truePositive = [...actualSet].filter((id) => goldSet.has(id)).length;
    tp += truePositive;
    predicted += actualSet.size;
    gold += goldSet.size;
    for (const id of item.highPriorityClaimIds ?? []) {
      highPriorityTotal += 1;
      if (!actualSet.has(id)) {
        highPriorityMissed += 1;
        failures.push({ caseId: item.id, category: item.category, check: 'high_priority_claim', expected: id, actual: 'omitted' });
      }
    }
    for (const [id, expected] of Object.entries(item.goldVerdicts ?? {})) {
      verdictTotal += 1;
      const value = actual.predictedVerdicts?.[id];
      if (value === expected) verdictCorrect += 1;
      else failures.push({ caseId: item.id, category: item.category, check: 'verdict:' + id, expected, actual: value ?? 'missing' });
    }
    for (const [id, expected] of Object.entries(item.goldEvidenceRelations ?? {})) {
      relationTotal += 1;
      const value = actual.predictedEvidenceRelations?.[id];
      if (value === expected) relationCorrect += 1;
      else failures.push({ caseId: item.id, category: item.category, check: 'evidence_relation:' + id, expected, actual: value ?? 'missing' });
    }
    for (const [id, expected] of Object.entries(item.goldCitationStates ?? {})) {
      citationTotal += 1;
      const value = actual.predictedCitationStates?.[id];
      if (value === expected) citationCorrect += 1;
      else failures.push({ caseId: item.id, category: item.category, check: 'citation_state:' + id, expected, actual: value ?? 'missing' });
    }
    for (const [id, expected] of Object.entries(item.goldSourceLineage ?? {})) {
      lineageTotal += 1;
      const value = actual.predictedSourceLineage?.[id];
      if (value === expected) lineageCorrect += 1;
      else failures.push({ caseId: item.id, category: item.category, check: 'source_lineage:' + id, expected, actual: value ?? 'missing' });
    }
    if (item.goldReasoningIssues !== undefined) {
      const expectedIssues = item.goldReasoningIssues;
      const predictedIssues = actual.predictedReasoningIssues ?? {};
      reasoningGold += Object.keys(expectedIssues).length;
      reasoningPredicted += Object.keys(predictedIssues).length;
      for (const [key, expected] of Object.entries(expectedIssues)) {
        const value = predictedIssues[key];
        if (value === expected) reasoningCorrect += 1;
        else failures.push({
          caseId: item.id,
          category: item.category,
          check: 'reasoning_issue:' + key,
          expected,
          actual: value ?? 'missing',
        });
      }
      for (const [key, value] of Object.entries(predictedIssues)) {
        if (!(key in expectedIssues)) {
          failures.push({
            caseId: item.id,
            category: item.category,
            check: 'reasoning_issue_false_positive:' + key,
            expected: 'not present',
            actual: value,
          });
        }
      }
    }
    if (item.expectedAuditValid !== undefined) {
      auditTotal += 1;
      if (actual.auditValid === item.expectedAuditValid) auditCorrect += 1;
      else failures.push({ caseId: item.id, category: item.category, check: 'audit_validity', expected: String(item.expectedAuditValid), actual: String(actual.auditValid) });
    }
  }
  const precision = ratio(tp, predicted);
  const recall = ratio(tp, gold);
  return {
    claimExtraction: { precision, recall, f1: f1(precision, recall) },
    highPriorityOmissionRate: ratio(highPriorityMissed, highPriorityTotal),
    verdictAccuracy: ratio(verdictCorrect, verdictTotal),
    evidenceRelationAccuracy: ratio(relationCorrect, relationTotal),
    citationStateAccuracy: ratio(citationCorrect, citationTotal),
    sourceLineageAccuracy: ratio(lineageCorrect, lineageTotal),
    reasoningIssueDetection: {
      precision: ratio(reasoningCorrect, reasoningPredicted),
      recall: ratio(reasoningCorrect, reasoningGold),
      f1: f1(ratio(reasoningCorrect, reasoningPredicted), ratio(reasoningCorrect, reasoningGold)),
    },
    auditValidationAccuracy: ratio(auditCorrect, auditTotal),
    caseCount: cases.length,
  };
}

/** Compare Agent observations with human-authored expected results. Null means no defined denominator. */
export function evaluateFactCheckCases(
  cases: FactCheckEvaluationCase[],
  observations: FactCheckEvaluationObservation[],
): EvaluationReport {
  const failures: EvaluationReport['failures'] = [];
  const observationMap = new Map<string, FactCheckEvaluationObservation>();
  const caseIds = new Set<string>();
  for (const item of cases) {
    if (caseIds.has(item.id)) {
      failures.push({ caseId: item.id, category: item.category, check: 'duplicate_case', expected: 'unique case ID', actual: 'duplicate' });
    }
    caseIds.add(item.id);
  }
  for (const observation of observations) {
    const category = cases.find((x) => x.id === observation.caseId)?.category ?? 'audit_completeness';
    if (!caseIds.has(observation.caseId)) {
      failures.push({ caseId: observation.caseId, category, check: 'unknown_observation', expected: 'known case ID', actual: 'unknown' });
    }
    if (observationMap.has(observation.caseId)) {
      failures.push({ caseId: observation.caseId, category, check: 'duplicate_observation', expected: 'one observation', actual: 'duplicate' });
    }
    observationMap.set(observation.caseId, observation);
  }
  const overall = evaluateGroup(cases, observationMap, failures);
  const categories: EvaluationReport['byCategory'] = {};
  for (const category of new Set(cases.map((x) => x.category))) {
    categories[category] = evaluateGroup(cases.filter((x) => x.category === category), observationMap, []);
  }
  return { overall, byCategory: categories, failures };
}
