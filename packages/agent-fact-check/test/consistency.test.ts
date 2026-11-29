import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCrossDocumentAssertions, type ConsistencyAssertion } from '../src/index.js';

const base = (id: string, documentId: string, extra: Partial<ConsistencyAssertion> = {}): ConsistencyAssertion => ({
  id, targetKind: 'relation_assertion', targetId: id,
  subject: 'Acme Corp', predicate: 'acquired', object: 'Beta Ltd',
  sourceDocumentId: documentId, sourceQuote: 'Acme acquired Beta.',
  polarity: 'affirmed', scope: 'global', validFrom: '2024-01-01', validTo: '2024-12-31',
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

test('detects numeric disagreement only with matching unit and scope', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { value: 100, unit: 'USD' }),
    base('r2', 'doc-2', { value: 120, unit: 'USD' }),
  ]);
  assert.equal(findings[0].kind, 'numeric_conflict');
});

test('detects shared upstream sources rather than counting duplicate reports as corroboration', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1', { sourceLineageIds: ['filing-2024'] }),
    base('r2', 'doc-2', { sourceLineageIds: ['filing-2024'] }),
  ]);
  assert.equal(findings[0].kind, 'shared_upstream_source');
});

test('does not compare different documents when normalized assertion keys differ', () => {
  const findings = compareCrossDocumentAssertions([
    base('r1', 'doc-1'),
    base('r2', 'doc-2', { object: 'Gamma Ltd' }),
  ]);
  assert.equal(findings.length, 0);
});
