import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateFactCheckCases, type FactCheckEvaluationCase } from '../src/index.js';

const cases: FactCheckEvaluationCase[] = [{
  id: 'citation-real-but-unsupported',
  category: 'citation',
  description: 'The source exists but does not support the attached claim.',
  goldClaimIds: ['claim-a', 'claim-b'],
  highPriorityClaimIds: ['claim-a'],
  goldVerdicts: { 'claim-a': 'unverifiable' },
  goldEvidenceRelations: { 'passage-a': 'irrelevant' },
  goldCitationStates: { 'ref-a.resolution': 'resolved', 'ref-a.identity': 'exact_match', 'ref-a.support': 'irrelevant' },
  expectedAuditValid: false,
}, {
  id: 'blocked-source',
  category: 'citation',
  description: 'A bot wall is an access limitation, not proof of fabrication.',
  goldClaimIds: ['claim-c'],
  goldVerdicts: { 'claim-c': 'unverifiable' },
  expectedAuditValid: true,
}];

test('computes extraction, omission, verdict, relation and audit metrics', () => {
  const report = evaluateFactCheckCases(cases, [{
    caseId: 'citation-real-but-unsupported',
    predictedClaimIds: ['claim-a'],
    predictedVerdicts: { 'claim-a': 'unverifiable' },
    predictedEvidenceRelations: { 'passage-a': 'irrelevant' },
    predictedCitationStates: { 'ref-a.resolution': 'resolved', 'ref-a.identity': 'exact_match', 'ref-a.support': 'irrelevant' },
    auditValid: false,
  }, {
    caseId: 'blocked-source',
    predictedClaimIds: ['claim-c'],
    predictedVerdicts: { 'claim-c': 'unverifiable' },
    auditValid: true,
  }]);
  assert.equal(report.overall.claimExtraction.precision.value, 1);
  assert.equal(report.overall.claimExtraction.recall.value, 2 / 3);
  assert.equal(report.overall.highPriorityOmissionRate.value, 0);
  assert.equal(report.overall.verdictAccuracy.value, 1);
  assert.equal(report.overall.evidenceRelationAccuracy.value, 1);
  assert.equal(report.overall.citationStateAccuracy.value, 1);
  assert.equal(report.overall.sourceLineageAccuracy.value, null);
  assert.equal(report.overall.auditValidationAccuracy.value, 1);
  assert.equal(report.failures.length, 0);
});

test('scores source-lineage states and exposes an incorrect independence claim', () => {
  const lineageCases: FactCheckEvaluationCase[] = [{
    id: 'sap-news-lineage',
    category: 'source_lineage',
    description: 'CNBC repeats Bloomberg; Reuters lineage remains unknown.',
    goldClaimIds: ['claim-1'],
    goldSourceLineage: {
      'source-cnbc': 'known_dependent',
      'source-bloomberg': 'unknown',
      'source-reuters': 'unknown',
      'source-sap-q3': 'verified_independent',
    },
  }];
  const report = evaluateFactCheckCases(lineageCases, [{
    caseId: 'sap-news-lineage',
    predictedClaimIds: ['claim-1'],
    predictedSourceLineage: {
      'source-cnbc': 'known_dependent',
      'source-bloomberg': 'unknown',
      'source-reuters': 'verified_independent',
      'source-sap-q3': 'verified_independent',
    },
  }]);
  assert.equal(report.overall.sourceLineageAccuracy.value, 0.75);
  assert.ok(report.failures.some((item) => item.check === 'source_lineage:source-reuters'));
});

test('reports missing observations and does not invent metrics for empty denominators', () => {
  const report = evaluateFactCheckCases([cases[0]], []);
  assert.equal(report.overall.claimExtraction.recall.value, 0);
  assert.equal(report.overall.claimExtraction.precision.value, null);
  assert.equal(report.overall.verdictAccuracy.value, 0);
  assert.equal(report.overall.highPriorityOmissionRate.value, 1);
  assert.equal(report.failures.some((x) => x.check === 'observation'), true);
});

test('reports unexpected and incorrect outputs with case identifiers', () => {
  const report = evaluateFactCheckCases([cases[0]], [{
    caseId: cases[0].id,
    predictedClaimIds: ['claim-a', 'invented-claim'],
    predictedVerdicts: { 'claim-a': 'supported' },
    predictedEvidenceRelations: { 'passage-a': 'supports' },
    predictedCitationStates: { 'ref-a.resolution': 'dead' },
    auditValid: true,
  }]);
  assert.equal(report.overall.claimExtraction.precision.value, 0.5);
  assert.equal(report.overall.claimExtraction.recall.value, 0.5);
  assert.ok(report.failures.some((x) => x.check === 'verdict:claim-a'));
  assert.ok(report.failures.some((x) => x.check === 'evidence_relation:passage-a'));
  assert.ok(report.failures.some((x) => x.check === 'citation_state:ref-a.resolution'));
  assert.ok(report.failures.some((x) => x.check === 'audit_validity'));
});

test('flags observations that do not belong to the evaluation dataset', () => {
  const report = evaluateFactCheckCases([], [{
    caseId: 'unknown-case',
    predictedClaimIds: [],
  }]);
  assert.ok(report.failures.some((x) => x.check === 'unknown_observation'));
});


test('scores reasoning issue detection and penalizes false-positive fallacy labels', () => {
  const reasoningCases: FactCheckEvaluationCase[] = [{
    id: 'causal-overreach',
    category: 'reasoning_audit',
    description: 'A before/after comparison is used as proof of causation.',
    goldClaimIds: ['claim-cause'],
    goldReasoningIssues: {
      'claim-cause:false_cause': 'substantiated',
    },
  }, {
    id: 'valid-limited-claim',
    category: 'reasoning_audit',
    description: 'A source reports an association and the report keeps the wording correlational.',
    goldClaimIds: ['claim-association'],
    goldReasoningIssues: {},
  }];
  const report = evaluateFactCheckCases(reasoningCases, [{
    caseId: 'causal-overreach',
    predictedClaimIds: ['claim-cause'],
    predictedReasoningIssues: {
      'claim-cause:false_cause': 'substantiated',
    },
  }, {
    caseId: 'valid-limited-claim',
    predictedClaimIds: ['claim-association'],
    predictedReasoningIssues: {
      'claim-association:false_cause': 'suspected',
    },
  }]);
  assert.equal(report.overall.reasoningIssueDetection.precision.value, 0.5);
  assert.equal(report.overall.reasoningIssueDetection.recall.value, 1);
  assert.equal(report.overall.reasoningIssueDetection.f1, 2 / 3);
  assert.ok(report.failures.some((item) => item.check === 'reasoning_issue_false_positive:claim-association:false_cause'));
});

test('does not invent reasoning issue metrics when the case does not evaluate them', () => {
  const report = evaluateFactCheckCases(cases, []);
  assert.equal(report.overall.reasoningIssueDetection.precision.value, null);
  assert.equal(report.overall.reasoningIssueDetection.recall.value, null);
  assert.equal(report.overall.reasoningIssueDetection.f1, null);
});
