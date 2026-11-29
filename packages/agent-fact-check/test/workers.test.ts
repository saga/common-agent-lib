import assert from 'node:assert/strict';
import test from 'node:test';
import { createIsolatedWorkPlan, validateWorkExecutions } from '../src/index.js';

test('creates independent work items without sibling context sharing', () => {
  const plan = createIsolatedWorkPlan({
    auditId: 'audit-1',
    kind: 'claim_verify',
    createdAt: '2026-11-29T12:00:00Z',
    subjects: [
      { id: 'claim-1', inputs: [{ id: 'c1', kind: 'claim', contentHash: 'hash-1' }] },
      { id: 'claim-2', inputs: [{ id: 'c2', kind: 'claim', contentHash: 'hash-2' }] },
    ],
  });
  assert.equal(plan.workItems.length, 2);
  assert.deepEqual(plan.workItems[0].sharedContextRefs, []);
  assert.equal(plan.workItems[0].isolation.siblingOutputsVisible, false);
  assert.equal(plan.workItems[0].isolation.mutableSharedMemory, false);
  assert.notEqual(plan.workItems[0].id, plan.workItems[1].id);
});

test('rejects missing, duplicate, or hash-mismatched worker executions', () => {
  const plan = createIsolatedWorkPlan({
    auditId: 'audit-1',
    kind: 'claim_verify',
    createdAt: '2026-11-29T12:00:00Z',
    subjects: [
      { id: 'claim-1', inputs: [{ id: 'c1', kind: 'claim', contentHash: 'expected' }] },
      { id: 'claim-2', inputs: [{ id: 'c2', kind: 'claim', contentHash: 'hash-2' }] },
    ],
  });
  const execution = {
    workItemId: plan.workItems[0].id,
    worker: { actorId: 'worker-1', actorName: 'Claim verifier', actorKind: 'agent' as const },
    startedAt: '2026-11-29T12:00:01Z',
    completedAt: '2026-11-29T12:00:02Z',
    status: 'completed' as const,
    inputHashes: { c1: 'wrong', 'sibling-result': 'unexpected' },
    outputRefs: [{ id: 'out-1', kind: 'evidence' as const, contentHash: 'out-hash' }],
  };
  const issues = validateWorkExecutions(plan, [execution, execution]);
  assert.ok(issues.some((x) => x.startsWith('input_hash_mismatch:')));
  assert.ok(issues.some((x) => x.startsWith('unapproved_context_input:')));
  assert.ok(issues.some((x) => x.startsWith('duplicate_execution:')));
  assert.ok(issues.some((x) => x.startsWith('missing_execution:')));
});
