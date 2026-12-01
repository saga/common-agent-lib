import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { CopilotFactCheckWorker } from '../src/workers/copilot.js';
import type { CopilotFactCheckRuntimePort } from '../src/index.js';
import type { CopilotClient } from '@microsoft/copilot-sdk';
type CopilotCreateSessionConfig = Parameters<CopilotClient['createSession']>[0];
import type { FactCheckWorkItem, ImmutableInputRef } from '../src/workers.js';

const hash = (value: string) => 'sha256:' + createHash('sha256').update(value).digest('hex');
const item = (id: string, input: ImmutableInputRef): FactCheckWorkItem => ({
  id, auditId: 'audit-1', kind: 'claim_verify', subjectId: id,
  inputs: [input], sharedContextRefs: [],
  isolation: { siblingOutputsVisible: false, mutableSharedMemory: false },
  dependsOn: [], createdAt: '2026-11-29T10:00:00Z',
});

function fakeRuntime() {
  const sessions: Array<{ sessionId?: string }> = [];
  const deleted: string[] = [];
  const prompts: string[] = [];
  const runtime = {
    async createSession(config: { sessionId?: string }) {
      sessions.push(config);
      return { sessionId: config.sessionId } as never;
    },
    async runTurn(input: { prompt: string }) {
      prompts.push(input.prompt);
      return { content: 'verified output', chars: 15, timedOut: false };
    },
    async deleteSession(id: string) { deleted.push(id); },
  } as unknown as CopilotFactCheckRuntimePort;
  return { runtime, sessions, deleted, prompts };
}

test('uses a new Copilot session for every work item and persists output provenance', async () => {
  const fake = fakeRuntime();
  const worker = new CopilotFactCheckWorker({
    runtime: fake.runtime,
    loadInput: async () => 'frozen claim text',
    buildPrompt: async (work, inputs) => work.subjectId + ':' + inputs.map((x) => x.content).join('|'),
    createSessionConfig: () => ({ model: 'gpt-5-mini' } as CopilotCreateSessionConfig),
    identifyWorker: () => ({
      actorId: 'copilot-worker', actorName: 'Copilot worker', actorKind: 'agent',
      provider: 'github-copilot-sdk', model: 'gpt-5-mini', promptVersion: 'verify-v1',
    }),
    persistOutput: async ({ content, item: work }) => ({
      id: 'output-' + work.id, kind: 'worker_output', contentHash: hash(content),
      uri: 'file:///outputs/' + work.id,
    }),
    now: (() => { let n = 0; return () => new Date(Date.UTC(2026, 10, 29, 10, 0, n++)).toISOString(); })(),
  });
  const input = { id: 'claim-input', kind: 'claim' as const, contentHash: hash('frozen claim text') };
  const first = await worker.execute(item('claim-1', input));
  const second = await worker.execute(item('claim-2', input));
  assert.equal(first.execution.status, 'completed');
  assert.equal(second.execution.status, 'completed');
  assert.notEqual(fake.sessions[0].sessionId, fake.sessions[1].sessionId);
  assert.deepEqual(fake.deleted, fake.sessions.map((x) => x.sessionId));
  assert.equal(first.execution.outputRefs[0].kind, 'worker_output');
  assert.equal(fake.prompts.length, 2);
});

test('rejects changed frozen inputs before creating a model session', async () => {
  const fake = fakeRuntime();
  const worker = new CopilotFactCheckWorker({
    runtime: fake.runtime,
    loadInput: async () => 'changed claim text',
    buildPrompt: () => 'must not run',
    createSessionConfig: () => ({} as CopilotCreateSessionConfig),
    identifyWorker: () => ({ actorId: 'worker', actorName: 'Worker', actorKind: 'agent' }),
    persistOutput: async () => { throw new Error('must not persist'); },
  });
  const result = await worker.execute(item('claim-1', {
    id: 'claim-input', kind: 'claim', contentHash: hash('original claim text'),
  }));
  assert.equal(result.execution.status, 'failed');
  assert.equal(result.execution.errorCode, 'input_hash_mismatch');
  assert.equal(fake.sessions.length, 0);
});
