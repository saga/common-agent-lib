import { randomUUID } from "node:crypto";
import {
  CopilotClient,
  type CopilotClientOptions,
  type CopilotSession,
} from "@microsoft/copilot-sdk";
import { renderAdvisorContext } from "./context.js";
import { resolveAdvisorProfile } from "./profiles.js";
import { ADVISOR_RESPONSE_SCHEMA, parseAdvisorResponse } from "./response.js";
import {
  AdvisorBudgetExceededError,
  InMemoryAdvisorBudgetStore,
} from "./budget-store.js";
import { normalizeAdvisorUsageCall, summarizeAdvisorUsage } from "./usage.js";
import type {
  AdvisorConsultationEvent,
  AdvisorConsultationRequest,
  AdvisorConsultationResult,
  AdvisorProfile,
  AdvisorServiceOptions,
  AdvisorUsageCall,
} from "./types.js";

export { AdvisorBudgetExceededError } from "./budget-store.js";

export interface AdvisorServiceConfig extends AdvisorServiceOptions {
  copilot?: CopilotClientOptions;
}

export class AdvisorService {
  private client?: CopilotClient;
  private ownsClient = false;
  private starting?: Promise<CopilotClient>;
  private closed = false;
  private readonly activeSessions = new Set<CopilotSession>();
  private readonly profiles: readonly AdvisorProfile[];
  private readonly options: AdvisorServiceConfig;
  private readonly budgetStore: NonNullable<AdvisorServiceOptions["budgetStore"]>;

  constructor(options: AdvisorServiceConfig = {}) {
    this.options = options;
    this.profiles = options.profiles ?? [];
    this.budgetStore = options.budgetStore ?? new InMemoryAdvisorBudgetStore();
    const limit = options.maxConsultationsPerRun ?? 5;
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("maxConsultationsPerRun must be a positive integer.");
    }
  }

  private async getClient(): Promise<CopilotClient> {
    if (this.closed) throw new Error("AdvisorService is closed.");
    if (this.client) return this.client;
    if (this.starting) return this.starting;

    const starting = (async () => {
      const ownsClient = !this.options.createClient;
      const client = this.options.createClient
        ? this.options.createClient()
        : new CopilotClient({ ...this.options.copilot, mode: "empty" });
      try {
        await client.start();
        if (this.closed) {
          if (ownsClient) await client.stop();
          throw new Error("AdvisorService was closed while starting.");
        }
        this.client = client;
        this.ownsClient = ownsClient;
        return client;
      } catch (error) {
        if (ownsClient && !this.client) {
          try { await client.stop(); } catch { /* preserve startup error */ }
        }
        throw error;
      }
    })();
    this.starting = starting;
    try {
      return await starting;
    } finally {
      if (this.starting === starting) this.starting = undefined;
    }
  }

  private async emit(event: AdvisorConsultationEvent): Promise<void> {
    try {
      await this.options.onEvent?.(event);
    } catch {
      // Telemetry is best-effort and must not change the consultation result.
    }
  }

  /** Reset a Run's budget after the host has completed or explicitly restarted that Run. */
  async resetBudget(budgetKey: string): Promise<void> {
    if (!budgetKey.trim()) throw new Error("budgetKey must not be empty.");
    await this.budgetStore.reset(budgetKey);
  }

  /** Read the number of consultation attempts reserved for a Run. */
  async getBudgetUsage(budgetKey: string): Promise<number> {
    if (!budgetKey.trim()) throw new Error("budgetKey must not be empty.");
    return this.budgetStore.getUsage(budgetKey);
  }

  async consult(request: AdvisorConsultationRequest): Promise<AdvisorConsultationResult> {
    if (this.closed) throw new Error("AdvisorService is closed.");
    if (!request.question?.trim()) throw new Error("Advisor question must not be empty.");
    if (request.signal?.aborted) throw request.signal.reason ?? new Error("Consultation aborted.");

    const context = renderAdvisorContext(request.context, this.options.maxContextChars ?? 80_000);
    const consultationId = randomUUID();
    const profile = resolveAdvisorProfile(request.profile, this.profiles);
    const model = profile.model ?? this.options.defaultModel ?? "auto";
    const startedAt = Date.now();
    const budgetKey = request.budgetKey?.trim();
    const budgetLimit = this.options.maxConsultationsPerRun ?? 5;
    if (request.budgetKey !== undefined && !budgetKey) {
      throw new Error("budgetKey must not be empty.");
    }
    if (budgetKey) {
      // Reservation is atomic and counts attempts, including failed calls.
      await this.budgetStore.reserve(budgetKey, budgetLimit);
    }

    await this.emit({ type: "started", consultationId, profileId: profile.id, model });
    let session: CopilotSession | undefined;
    const usageCalls: AdvisorUsageCall[] = [];
    try {
      const client = await this.getClient();
      session = await client.createSession({
        model,
        events: { streaming: true },
        inference: {
          reasoningEffort: profile.reasoningEffort
            ?? this.options.defaultReasoningEffort
            ?? "high",
        },
        systemMessage: {
          mode: "replace",
          content: profile.systemPrompt,
        },
        // Advisor is deliberately tool-less: no shell, filesystem, MCP or business actions.
        tools: { availableTools: [] },
      });
      this.activeSessions.add(session);
      session.on("assistant.usage", (event) => {
        const call = normalizeAdvisorUsageCall(event.data);
        if (call) usageCalls.push(call);
      });

      const prompt = [
        "Review the following Worker decision independently.",
        "",
        "## Consultation question",
        request.question.trim(),
        request.currentDecision?.trim() ? "\n## Worker's current decision\n" + request.currentDecision.trim() : "",
        request.alternatives?.length
          ? "\n## Alternatives already considered\n" + request.alternatives.map((item, index) => `${index + 1}. ${item}`).join("\n")
          : "",
        "",
        "## Context package",
        context,
        "",
        "Return a complete response matching the required JSON schema. Use insufficient_information when the supplied evidence cannot support a sound recommendation.",
      ].filter(Boolean).join("\n");

      const timeoutMs = request.timeoutMs ?? this.options.defaultTimeoutMs ?? 120_000;
      const abortHandler = () => {
        void session?.abort().catch(() => undefined);
      };
      request.signal?.addEventListener("abort", abortHandler, { once: true });
      try {
        if (request.signal?.aborted) {
          throw request.signal.reason ?? new Error("Consultation aborted.");
        }
        const pending = session.sendAndWait({
          prompt,
          responseSchema: ADVISOR_RESPONSE_SCHEMA,
        }, timeoutMs);
        // Cover the narrow race where the signal fires after the check but before
        // sendAndWait has registered its active turn with the runtime.
        if (request.signal?.aborted) abortHandler();
        const message = await pending;
        if (request.signal?.aborted) {
          throw request.signal.reason ?? new Error("Consultation aborted.");
        }
        const response = parseAdvisorResponse(message?.data?.content);
        const durationMs = Date.now() - startedAt;
        const usage = summarizeAdvisorUsage(usageCalls);
        const result: AdvisorConsultationResult = {
          consultationId,
          profileId: profile.id,
          profileName: profile.name,
          model,
          durationMs,
          usage,
          response,
        };
        await this.emit({
          type: "completed",
          consultationId,
          profileId: profile.id,
          model,
          durationMs,
          usage,
        });
        return result;
      } finally {
        request.signal?.removeEventListener("abort", abortHandler);
      }
    } catch (error) {
      await this.emit({
        type: "failed",
        consultationId,
        profileId: profile.id,
        model,
        durationMs: Date.now() - startedAt,
        usage: summarizeAdvisorUsage(usageCalls),
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      if (session) {
        this.activeSessions.delete(session);
        try {
          await session.disconnect();
        } catch {
          // Still attempt to delete the ephemeral session below.
        }
        try {
          const client = this.client;
          await client?.deleteSession(session.sessionId);
        } catch {
          // Session cleanup is best-effort; do not mask the consultation result.
        }
      }
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const sessions = [...this.activeSessions];
    await Promise.all(sessions.map(async (session) => {
      try { await session.abort(); } catch { /* best effort */ }
      try { await session.disconnect(); } catch { /* best effort */ }
    }));
    const client = this.client;
    const shouldStopClient = this.ownsClient || this.options.stopClientOnClose === true;
    this.client = undefined;
    this.ownsClient = false;
    if (client && shouldStopClient) {
      await client.stop();
    }
  }
}
