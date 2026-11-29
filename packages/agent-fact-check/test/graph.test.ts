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
      content_hash: 'chunk-hash',
      extraction_run_id: 'run-1',
      task_id: 'task-1',
      worker_id: 'worker-1',
      extraction_model: 'claude-haiku-5-5',
      model_version: 'claude-haiku-5-5',
      prompt_version: 'extract-v1',
    }],
  }, 'graph-artifact-1');
  assert.equal(assertions.length, 1);
  assert.equal(assertions[0].subject, 'Company A');
  assert.equal(assertions[0].object, 'Company B');
  assert.deepEqual(assertions[0].claimIds, ['claim-1']);
  assert.equal(assertions[0].sourceQuote, 'Company A acquired Company B.');
  assert.equal(assertions[0].extractionRunId, 'run-1');
  assert.equal(assertions[0].workerId, 'worker-1');
  assert.equal(assertions[0].graphArtifactId, 'graph-artifact-1');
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

test('keeps incidental graph edges out of the Audit Ledger', () => {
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
  assert.deepEqual(assertions, []);
});

test('refuses to promote a Claim-linked graph edge without exact source provenance', () => {
  assert.throws(() => relationAssertionsFromGraph({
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
      claim_ids: ['claim-1'],
    }],
  }), /Claim-linked graph relations require an exact source quote and locator/);
});
