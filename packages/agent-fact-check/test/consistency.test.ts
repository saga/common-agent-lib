[object Object]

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
