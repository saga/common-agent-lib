import { createHash, randomUUID } from 'node:crypto';
import type { CopilotClient, CopilotSession } from '@github/copilot-sdk';

type CopilotCreateSessionConfig = Parameters<CopilotClient['createSession']>[0];
export interface CopilotFactCheckRuntimePort {
  createSession(config: CopilotCreateSessionConfig): Promise<CopilotSession>;
  runTurn(input: { turnId: string; lockKey: string; session: CopilotSession; prompt: string; timeoutMs?: number }): Promise<{ content: string }>;
  deleteSession(sessionId: string): Promise<void>;
}
import type {
  FactCheckWorkExecution, FactCheckWorkItem, FactCheckWorkerIdentity, ImmutableInputRef,
} from '@saga/agent-fact-check';

export interface ResolvedWorkerInput {
  ref: ImmutableInputRef;
  content: string | Uint8Array;
}
export interface CopilotFactCheckWorkerOptions {
  runtime: CopilotFactCheckRuntimePort;
  loadInput(ref: ImmutableInputRef): Promise<string | Uint8Array>;
  buildPrompt(item: FactCheckWorkItem, inputs: readonly ResolvedWorkerInput[]): Promise<string> | string;
  createSessionConfig(item: FactCheckWorkItem): Promise<CopilotCreateSessionConfig> | CopilotCreateSessionConfig;
  identifyWorker(item: FactCheckWorkItem, config: CopilotCreateSessionConfig): FactCheckWorkerIdentity;
  persistOutput(input: {
    item: FactCheckWorkItem;
    content: string;
    contentHash: string;
  }): Promise<ImmutableInputRef>;
  timeoutMs?: number;
  now?: () => string;
}
export interface CopilotFactCheckWorkerResult {
  execution: FactCheckWorkExecution;
  content?: string;
}

function bytesOf(value: string | Uint8Array): Uint8Array {
  return typeof value === 'string' ? new TextEncoder().encode(value) : value;
}
function hash(value: string | Uint8Array): string {
  return 'sha256:' + createHash('sha256').update(bytesOf(value)).digest('hex');
}

/**
 * Executes one work item in a brand-new Copilot session. No session ID or
 * conversation history is reused across work items.
 */
export class CopilotFactCheckWorker {
  constructor(private readonly options: CopilotFactCheckWorkerOptions) {}

  async execute(item: FactCheckWorkItem): Promise<CopilotFactCheckWorkerResult> {
    const now = this.options.now ?? (() => new Date().toISOString());
    const startedAt = now();
    const executionId = randomUUID();
    const sessionId = 'fact-check-' + executionId;
    const inputRefs = [...item.inputs, ...item.sharedContextRefs];
    const inputHashes: Record<string, string> = {};
    let sessionCreated = false;
    let content: string | undefined;
    let worker: FactCheckWorkerIdentity = {
      actorId: 'copilot-fact-check-worker',
      actorName: 'Copilot Fact Check Worker',
      actorKind: 'agent',
      provider: 'github-copilot-sdk',
    };

    try {
      const resolved: ResolvedWorkerInput[] = [];
      for (const ref of inputRefs) {
        const value = await this.options.loadInput(ref);
        const actualHash = hash(value);
        inputHashes[ref.id] = actualHash;
        if (actualHash !== ref.contentHash) {
          throw Object.assign(new Error('Immutable worker input hash mismatch: ' + ref.id), { code: 'input_hash_mismatch' });
        }
        resolved.push({
          ref,
          content: typeof value === 'string' ? value : new TextDecoder().decode(value),
        });
      }

      const prompt = await this.options.buildPrompt(item, resolved);
      if (!prompt.trim()) throw Object.assign(new Error('Worker prompt is empty.'), { code: 'empty_prompt' });

      const baseConfig = await this.options.createSessionConfig(item);
      const config: CopilotCreateSessionConfig = { ...baseConfig, sessionId };
      worker = this.options.identifyWorker(item, config);
      worker.runtimeVersion ??= '0.1.0';
      if (!worker.actorId.trim() || !worker.actorName.trim()
        || !worker.provider?.trim() || !worker.model?.trim() || !worker.promptVersion?.trim()) {
        throw Object.assign(new Error('Worker identity is incomplete.'), { code: 'invalid_worker_identity' });
      }

      const session = await this.options.runtime.createSession(config);
      sessionCreated = true;
      const result = await this.options.runtime.runTurn({
        turnId: item.id + ':' + executionId,
        lockKey: sessionId,
        session,
        prompt,
        timeoutMs: this.options.timeoutMs ?? 180_000,
      });
      content = result.content;
      if (!content.trim()) throw Object.assign(new Error('Copilot returned an empty worker result.'), { code: 'empty_worker_output' });

      const output = await this.options.persistOutput({
        item,
        content,
        contentHash: hash(content),
      });
      if (output.kind !== 'worker_output' || output.contentHash !== hash(content)) {
        throw Object.assign(new Error('Output persistence must return a worker_output reference with the exact content hash.'), { code: 'invalid_output_reference' });
      }
      return {
        execution: {
          workItemId: item.id,
          worker,
          sessionId,
          startedAt,
          completedAt: now(),
          status: 'completed',
          inputHashes,
          outputRefs: [output],
        },
        content,
      };
    } catch (error) {
      const value = error as Error & { code?: string };
      return {
        execution: {
          workItemId: item.id,
          worker,
          ...(sessionCreated ? { sessionId } : {}),
          startedAt,
          completedAt: now(),
          status: 'failed',
          inputHashes,
          outputRefs: [],
          errorCode: value.code ?? 'worker_execution_failed',
          errorSummary: value.message ?? String(error),
        },
        ...(content !== undefined ? { content } : {}),
      };
    } finally {
      if (sessionCreated) {
        try {
          await this.options.runtime.deleteSession(sessionId);
        } catch {
          // The host should monitor runtime cleanup; a failed turn is not rewritten as success.
        }
      }
    }
  }
}
