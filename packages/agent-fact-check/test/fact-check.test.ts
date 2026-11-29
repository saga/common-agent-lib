import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateCagr, calculatePercentageChange, compareNumericValues,
  findSharedEvidenceAncestors, summarizeEvidenceCoverage,
  type Claim, type EvidenceSource,
} from '../src/index.js';

test('calculates CAGR over the supplied number of periods', () => {
  assert.ok(Math.abs(calculateCagr(100, 144, 2) - 0.2) < 1e-12);
});
test('rejects invalid CAGR inputs', () => {
  assert.throws(() => calculateCagr(0, 144, 2), RangeError);
  assert.throws(() => calculateCagr(100, 144, 0), RangeError);
});
test('calculates percentage change with a signed result', () => {
  assert.equal(calculatePercentageChange(100, 125), 0.25);
  assert.equal(calculatePercentageChange(100, 75), -0.25);
  assert.throws(() => calculatePercentageChange(0, 10), RangeError);
});
test('compares numeric values only within explicit tolerance', () => {
  assert.equal(compareNumericValues({ reportedValue: 20.01, calculatedValue: 20, absoluteTolerance: 0.01 }), true);
  assert.equal(compareNumericValues({ reportedValue: 20.1, calculatedValue: 20, relativeTolerance: 0.001 }), false);
});
test('reports evidence coverage without treating missing evidence as false', () => {
  const claims: Claim[] = [{
    id: 'c1', document: { documentId: 'd1', title: 'Report' },
    text: 'Revenue increased by 20%.', kind: 'financial', priority: 'critical',
    checkability: 'high', location: { quote: 'Revenue increased by 20%.' },
    entities: ['Company A'], citationMarkers: [],
  }, {
    id: 'c2', document: { documentId: 'd1', title: 'Report' },
    text: 'The market may expand.', kind: 'forecast', priority: 'normal',
    checkability: 'low', location: { quote: 'The market may expand.' },
    entities: [], citationMarkers: [],
  }];
  const coverage = summarizeEvidenceCoverage(claims, [], []);
  assert.equal(coverage.totalClaims, 2);
  assert.equal(coverage.assessedClaims, 0);
  assert.deepEqual(coverage.highPriorityUnverified, ['c1']);
  assert.deepEqual(coverage.claimsWithoutEvidence, ['c1', 'c2']);
});
test('finds shared upstream evidence sources', () => {
  const sources: EvidenceSource[] = [
    { id: 'original', title: 'Original data', uri: 'https://example.org/original',
      sourceKind: 'official_statistics', accessedAt: '2026-11-29T00:00:00Z',
      isPrimarySource: true, derivedFrom: [] },
    { id: 'report-a', title: 'Report A', uri: 'https://example.org/a',
      sourceKind: 'industry_report', accessedAt: '2026-11-29T00:00:00Z',
      isPrimarySource: false, derivedFrom: ['original'] },
    { id: 'report-b', title: 'Report B', uri: 'https://example.org/b',
      sourceKind: 'industry_report', accessedAt: '2026-11-29T00:00:00Z',
      isPrimarySource: false, derivedFrom: ['report-a'] },
  ];
  assert.deepEqual(findSharedEvidenceAncestors(sources).get('report-b'), ['report-a', 'original']);
});
