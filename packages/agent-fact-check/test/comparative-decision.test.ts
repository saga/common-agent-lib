import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateFactCheckCases, type FactCheckEvaluationCase } from '../src/index.js';

const dataset = JSON.parse(readFileSync(new URL('../fixtures/evaluation/cases.json', import.meta.url), 'utf8')) as {
  schemaVersion: number;
  cases: FactCheckEvaluationCase[];
};

test('Mac mini comparison regression separates hardware facts from unverified runtime and value claims', () => {
  const scenario = dataset.cases.find((item) => item.id === 'mac-mini-48gb-vs-64gb-comparative-decision');
  assert.ok(scenario);
  assert.equal(scenario.category, 'comparative_decision');
  assert.deepEqual(scenario.goldVerdicts, {
    'claim-memory-capacity-delta': 'supported',
    'claim-memory-bandwidth-same': 'supported',
    'claim-japan-upgrade-price-delta': 'supported',
    'claim-qwen-q4-theoretical-file-fit': 'partially_supported',
    'claim-qwen-q4-load-verified': 'unverifiable',
    'claim-same-model-speed-premium': 'unverifiable',
    'decision-generic-value': 'not_a_factual_claim',
  });
  assert.deepEqual(scenario.highPriorityClaimIds, [
    'claim-qwen-q4-load-verified',
    'claim-same-model-speed-premium',
  ]);
});

test('comparative decision verdicts are evaluated at Claim level, not as one overall truth label', () => {
  const scenario = dataset.cases.find((item) => item.id === 'mac-mini-48gb-vs-64gb-comparative-decision');
  assert.ok(scenario);
  const report = evaluateFactCheckCases([scenario], [{
    caseId: scenario.id, predictedClaimIds: scenario.goldClaimIds,
    predictedVerdicts: scenario.goldVerdicts, predictedEvidenceRelations: scenario.goldEvidenceRelations,
    auditValid: false,
  }]);
  assert.equal(report.overall.claimExtraction.recall.value, 1);
  assert.equal(report.overall.verdictAccuracy.value, 1);
  assert.equal(report.overall.evidenceRelationAccuracy.value, 1);
  assert.equal(report.overall.auditValidationAccuracy.value, 1);
  assert.equal(report.failures.length, 0);
});
