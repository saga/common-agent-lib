import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareCrossDocumentAssertions,
  validateConsistencyReview,
  type ConsistencyAssertion,
  type ConsistencyReviewRun,
} from '../src/index.js';

const base = (id: string, documentId: string, extra: Partial<ConsistencyAssertion> = {}): ConsistencyAssertion => ({
  id, targetKind: 'relation_assertion', targetId: id,
  subject: 'Acme Corp', predicate: 'acquired', object: 'Beta Ltd',
  sourceAuditId: documentId === 'doc-1' ? 'audit-1' : 'audit-2',
  sourceDocumentId: documentId, sourceQuote: 'Acme acquired Beta.',
  polarity: 'affirmed', scope: 'global', validFrom: '2024-01-01', validTo: '2024-12-31',
  independenceStatus: 'verified_independent',
  ...extra,
});

test('detects corroborating relation assertions across documents', () => {
  const findings = compareCrossDocumentAssertions([base('r1', 'doc-1'), base('r2', 'doc-2')]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'corroborates');
  assert.equal(findings[0].requiresReview, true);
});

test('detects opposite polarity but does not decide which source is correct', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1'),
    base('r2', 'doc-2', { polarity: 'negated' }),
  ]);
  assert.equal(findings[0].kind, 'polarity_conflict');
});

test('does not treat non-overlapping validity periods as contradiction', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { validFrom: '2023-01-01', validTo: '2023-12-31' }),
    base('r2', 'doc-2', { validFrom: '2024-01-01', validTo: '2024-12-31' }),
  ]);
  assert.equal(findings[0].kind, 'temporal_difference');
});

test('keeps scope mismatches separate from contradictions', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { scope: 'United States' }),
    base('r2', 'doc-2', { scope: 'European Union', polarity: 'negated' }),
  ]);
  assert.equal(findings[0].kind, 'scope_difference');
});

test('detects numeric disagreement only with matching unit, scope and period', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { value: 100, unit: 'USD', period: 'FY2024' }),
    base('r2', 'doc-2', { value: 120, unit: 'USD', period: 'FY2024' }),
  ]);
  assert.equal(findings[0].kind, 'numeric_conflict');
});

test('does not treat unknown source lineage as independent corroboration', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { independenceStatus: 'unknown' }),
    base('r2', 'doc-2', { independenceStatus: 'unknown' }),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'independence_unknown');
});

test('detects shared upstream sources rather than counting duplicate reports as corroboration', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { sourceLineageIds: ['filing-2024'], independenceStatus: 'known_dependent' }),
    base('r2', 'doc-2', { sourceLineageIds: ['filing-2024'], independenceStatus: 'known_dependent' }),
  ]);
  assert.equal(findings[0].kind, 'shared_upstream_source');
});

test('does not compare different objects unless numeric metrics are explicitly comparable', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1'),
    base('r2', 'doc-2', { object: 'Gamma Ltd' }),
  ]);
  assert.equal(findings.length, 0);
});

test('compares numeric Claim metrics with different reported values', () => {
  const findings = compareCrossDocumentAssertions([
    base('m1', 'doc-1', { predicate: 'revenue', object: '100 USD', value: 100, unit: 'USD', period: 'FY2024', validFrom: undefined, validTo: undefined }),
    base('m2', 'doc-2', { predicate: 'revenue', object: '120 USD', value: 120, unit: 'USD', period: 'FY2024', validFrom: undefined, validTo: undefined }),
  ]);
  assert.equal(findings[0].kind, 'numeric_conflict');
});

test('validates append-only consistency review attribution', () => {
  const assertions = [base('r1', 'doc-1'), base('r2', 'doc-2')];
  const findings = compareCrossDocumentAssertions(assertions);
  const run: ConsistencyReviewRun = {
    schemaVersion: 1, reviewId: 'review-1',
    sourceAuditRevisions: [
      { auditId: 'audit-1', revision: 2, ledgerHash: 'sha256:a' },
      { auditId: 'audit-2', revision: 1, ledgerHash: 'sha256:b' },
    ],
    assertions, findings,
    resolutions: [{
      id: 'resolution-1', findingId: findings[0].id, decision: 'confirmed_conflict',
      rationale: 'Independent primary documents describe incompatible statements.',
      actor: { kind: 'human', id: 'reviewer-1', name: 'Reviewer' },
      resolvedAt: '2026-11-29T12:00:00Z', evidencePassageIds: [],
    }],
    status: 'reviewed', createdAt: '2026-11-29T11:00:00Z', updatedAt: '2026-11-29T12:00:00Z',
  };
  assert.deepEqual(validateConsistencyReview(run), []);
});

test('detects reversed endpoints only for explicitly directional predicates', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { directional: true }),
    base('r2', 'doc-2', { subject: 'Beta Ltd', object: 'Acme Corp', directional: true }),
  ]);
  assert.equal(findings[0].kind, 'direction_conflict');
  const symmetric = compareCrossDocumentAssertions([
    base('s1', 'doc-1'),
    base('s2', 'doc-2', { subject: 'Beta Ltd', object: 'Acme Corp' }),
  ]);
  assert.equal(symmetric.length, 0);
});


test('detects conflicting values only for explicitly single-valued predicates', () => {
  const findings = compareCrossDocumentAssertions([
    base('ceo-a', 'doc-1', {
      predicate: 'has CEO',
      object: 'Alice',
      singleValued: true,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    }),
    base('ceo-b', 'doc-2', {
      predicate: 'has CEO',
      object: 'Bob',
      singleValued: true,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    }),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'categorical_conflict');

  const multiValued = compareCrossDocumentAssertions([
    base('member-a', 'doc-1', { predicate: 'has member', object: 'Alice' }),
    base('member-b', 'doc-2', { predicate: 'has member', object: 'Bob' }),
  ]);
  assert.equal(multiValued.length, 0);
});
