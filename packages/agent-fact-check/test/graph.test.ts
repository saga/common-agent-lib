import assert from 'node:assert/strict';
import test from 'node:test';
import { relationAssertionsFromGraph } from '../src/index.js';

test('maps NetworkX JSON edges to traceable Audit Ledger assertions', () => {
  const assertions = relationAssertionsFromGraph({
    schema_version: 1,
    directed: true,
    multigraph: true,
    nodes: [{ id: 'Company A' }, { id: 'Company B' }],
    edges: [{
      source: 'Company A',
      target: 'Company B',
      key: 'report:claim-1:0',
      predicate: 'acquired',
      source_document: 'report',
      chunk_id: 'claim-1',
      claim_ids: ['claim-1'],
      source_quote: 'Company A acquired Company B.',
      source_location: { page: 4 },
    }],
  });
  assert.equal(assertions.length, 1);
  assert.equal(assertions[0].subject, 'Company A');
  assert.equal(assertions[0].object, 'Company B');
  assert.deepEqual(assertions[0].claimIds, ['claim-1']);
  assert.equal(assertions[0].sourceQuote, 'Company A acquired Company B.');
});

test('rejects graph edges with endpoints outside the graph', () => {
  assert.throws(() => relationAssertionsFromGraph({
    schema_version: 1,
    directed: true,
    multigraph: true,
    nodes: [{ id: 'A' }],
    edges: [{
      source: 'A',
      target: 'B',
      key: 'k',
      predicate: 'owns',
      source_document: 'doc',
      chunk_id: 'chunk',
    }],
  }), /unknown endpoint/);
});

test('does not invent missing source quotes or Claim mappings', () => {
  const assertions = relationAssertionsFromGraph({
    schema_version: 1,
    directed: true,
    multigraph: true,
    nodes: [{ id: 'A' }, { id: 'B' }],
    edges: [{
      source: 'A',
      target: 'B',
      key: 'k',
      predicate: 'owns',
      source_document: 'doc',
      chunk_id: 'chunk',
    }],
  });
  assert.equal(assertions[0].sourceQuote, '');
  assert.deepEqual(assertions[0].claimIds, []);
});
