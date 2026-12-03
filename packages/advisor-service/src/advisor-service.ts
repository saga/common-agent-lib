import { randomUUID } from "node:crypto";
import {
  CopilotClient,
  type CopilotClientOptions,
  type CopilotSession,
} from "@microsoft/copilot-sdk";
import { renderAdvisorContext } from "./context.js";
import { resolveAdvisorProfile } from "./profiles.js";
import { ADVISOR_RESPONSE_SCHEMA, parseAdvisorResponse } from "./response.js";
import type {
  AdvisorConsultationEvent,
  AdvisorConsultationRequest,
  AdvisorConsultationResult,
  AdvisorProfile,
  AdvisorServiceOptions,
} from "./types.js";

export class AdvisorBudgetExceededError extends Error {
  constructor(key: string, limit: number) {
    super(`Advisor consultation budget exceeded for '${key}' (limit: ${limit}).`);
    this.name = "AdvisorBudgetExceededError";
  }
}

export interface AdvisorServiceConfig extends AdvisorServiceOptions {
  copilot?: CopilotClientOptions;
}

export class AdvisorService {
  private client?: CopilotClient;
  private ownsClient = false;
  private starting?: Promise<CopilotClient>;
  private closed = false;
  private readonly activeSessions = new Set<CopilotSession>();
  private readonly consultationCounts = new Map<string, number>();
  private readonly profiles: readonly AdvisorProfile[];
  private readonly options: AdvisorServiceConfig;

  constructor(options: AdvisorServiceConfig = {}) {
    this.options = options;
    this.profiles = options.profiles ?? [];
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

  /** Clear the in-memory budget counter for a completed or explicitly reset Run. */
  resetBudget(budgetKey: string): void {
    this.consultationCounts.delete(budgetKey);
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
    const budgetKey = request.budgetKey;
    if (budgetKey) {
      const current = this.consultationCounts.get(budgetKey) ?? 0;
      const limit = this.options.maxConsultationsPerRun ?? 5;
      if (current >= limit) throw new AdvisorBudgetExceededError(budgetKey, limit);
      this.consultationCounts.set(budgetKey, current + 1);
    }

    await this.emit({ type: "started", consultationId, profileId: profile.id, model });
    let session: CopilotSession | undefined;
    try {
      const client = await this.getClient();
      session = await client.createSession({
        model,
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
        const result: AdvisorConsultationResult = {
          consultationId,
          profileId: profile.id,
          profileName: profile.name,
          model,
          durationMs,
          response,
        };
        await this.emit({
          type: "completed",
          consultationId,
          profileId: profile.id,
          model,
          durationMs,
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
