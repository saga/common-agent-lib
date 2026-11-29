import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEvidenceSourceLineage, compareCrossDocumentAssertions, validateAuditLedger } from '../src/index.js';
import { createShanghaiAiClaimCase } from './fixtures/shanghai-ai-claim.js';

test('real-world Shanghai AI-cause claim completes with role disambiguation and an unverifiable causal verdict', () => {
  const { ledger } = createShanghaiAiClaimCase();
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues, null, 2));
  assert.equal(ledger.assessments.find((x) => x.claimId === 'claim-mayor-role')?.verdict, 'unverifiable');
  assert.equal(ledger.assessments.find((x) => x.claimId === 'claim-ai-cause')?.verdict, 'unverifiable');
  assert.equal(ledger.relationAssessments?.[0]?.verdict, 'unverifiable');
  assert.equal(ledger.relationAssertions?.[0]?.extractionRunId, 'extract-shanghai-ai-2026-11-29');
  assert.equal(ledger.entityIdentityAssessments?.[0]?.status, 'ambiguous');
  assert.equal(ledger.credibilityRatings?.[0]?.level, 'insufficient');
});

test('does not complete causal verification without a relation-specific support search', () => {
  const { ledger } = createShanghaiAiClaimCase();
  ledger.searches = ledger.searches.filter((x) => x.id !== 'search-claim-ambiguity');
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'relation_no_evidence_without_search'));
});

test('does not turn missing causal evidence into a contradicted verdict', () => {
  const { ledger } = createShanghaiAiClaimCase();
  assert.equal(ledger.relationAssessments?.[0]?.verdict, 'unverifiable');
  assert.deepEqual(ledger.relationAssessments?.[0]?.evidencePassageIds, []);
});

test('SAP restructuring reports retain Bloomberg dependency and leave unverified sources unknown', () => {
  const lineage = buildEvidenceSourceLineage([
    { id: 'source-bloomberg', derivedFrom: [], lineageStatus: 'unknown' },
    { id: 'source-cnbc', derivedFrom: ['source-bloomberg'], lineageStatus: 'known_dependent' },
    { id: 'source-reuters', derivedFrom: [], lineageStatus: 'unknown' },
    { id: 'source-sap-q3', derivedFrom: [], lineageStatus: 'verified_independent' },
  ]);
  assert.equal(lineage.get('source-cnbc')?.status, 'known_dependent');
  assert.deepEqual(lineage.get('source-cnbc')?.sourceLineageIds, ['source-bloomberg', 'source-cnbc']);
  assert.equal(lineage.get('source-reuters')?.status, 'unknown');
  assert.equal(lineage.get('source-sap-q3')?.status, 'verified_independent');

  const findings = compareCrossDocumentAssertions([{
    id: 'cnbc-report', targetKind: 'claim', targetId: 'claim-cuts',
    subject: 'SAP', predicate: 'weighs_job_cuts', object: 'at_least_10000',
    sourceAuditId: 'audit-cnbc', sourceDocumentId: 'doc-cnbc',
    sourceQuote: 'SAP weighs cutting at least 10,000 jobs.',
    polarity: 'affirmed', period: '2026-11', scope: 'global',
    sourceLineageIds: lineage.get('source-cnbc')!.sourceLineageIds,
    independenceStatus: lineage.get('source-cnbc')!.status,
  }, {
    id: 'reuters-report', targetKind: 'claim', targetId: 'claim-cuts',
    subject: 'SAP', predicate: 'weighs_job_cuts', object: 'at_least_10000',
    sourceAuditId: 'audit-reuters', sourceDocumentId: 'doc-reuters',
    sourceQuote: 'SAP is considering major job cuts.',
    polarity: 'affirmed', period: '2026-11', scope: 'global',
    sourceLineageIds: lineage.get('source-reuters')!.sourceLineageIds,
    independenceStatus: lineage.get('source-reuters')!.status,
  }]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'independence_unknown');
});

test('cross-document consistency does not count copied official notices as independent corroboration', () => {
  const findings = compareCrossDocumentAssertions([{
    id: 'ccdi-notice', targetKind: 'claim', targetId: 'claim-1',
    subject: '陈吉宁', predicate: '接受审查调查', object: '涉嫌严重违纪违法',
    sourceAuditId: 'audit-ccdi', sourceDocumentId: 'doc-ccdi',
    sourceQuote: '陈吉宁涉嫌严重违纪违法，目前正接受审查调查。',
    polarity: 'affirmed', period: '2026-11-24', scope: '上海',
    sourceLineageIds: ['ccdi-notice-2026-11-24'],
  }, {
    id: 'shanghai-gov-followup', targetKind: 'claim', targetId: 'claim-2',
    subject: '陈吉宁', predicate: '接受审查调查', object: '涉嫌严重违纪违法',
    sourceAuditId: 'audit-shanghai-gov', sourceDocumentId: 'doc-shanghai-gov',
    sourceQuote: '坚决拥护党中央对陈吉宁涉嫌严重违纪违法进行审查调查的决定。',
    polarity: 'affirmed', period: '2026-11-24', scope: '上海',
    sourceLineageIds: ['ccdi-notice-2026-11-24'],
  }]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'shared_upstream_source');
});
