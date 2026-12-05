import assert from "node:assert/strict";
import test from "node:test";
import type { CopilotClient } from "@microsoft/copilot-sdk";
import {
  AdvisorService,
} from "../src/index.js";

const response = {
  recommendation: "revise",
  executiveSummary: "One material adjustment is required.",
  findings: [],
  alternatives: [],
  assumptions: [],
  unresolvedQuestions: [],
  confidence: 0.8,
};

test("consultation returns SDK usage and includes it in lifecycle events", async () => {
  let usageHandler: ((event: { data: unknown }) => void) | undefined;
  const session = {
    sessionId: "advisor-session-1",
    on: (eventName: string, handler: (event: { data: unknown }) => void) => {
      if (eventName === "assistant.usage") usageHandler = handler;
    },
    sendAndWait: async () => {
      usageHandler?.({
        data: {
          model: "gpt-5.4",
          inputTokens: 120,
          outputTokens: 40,
          reasoningTokens: 10,
          cacheReadTokens: 25,
          cacheWriteTokens: 5,
          cost: 1.25,
          aiCreditsStatus: "reported",
          copilotUsage: { totalNanoAiu: 375_000_000 },
        },
      });
      return { data: { content: JSON.stringify(response) } };
    },
    rpc: {
      usage: {
        getMetrics: async () => ({
          aiCreditsStatus: "complete",
          totalNanoAiu: 1_500_000_000,
          totalPremiumRequestCost: 1.25,
          modelMetrics: {},
        }),
      },
    },
    abort: async () => undefined,
    disconnect: async () => undefined,
  };
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => undefined,
    createSession: async () => session,
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  const events: Array<{ type: string; usage?: { inputTokens?: number } }> = [];
  const traceEvents: Array<{ traceId: string; usage?: { modelCalls: number } }> = [];
  const advisor = new AdvisorService({
    createClient: () => client,
    maxConsultationsPerRun: 1,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    onEvent: (event) => { events.push(event); },
    onTraceEvent: (event) => { traceEvents.push(event); },
  });

  const result = await advisor.consult({
    question: "Should we change the API contract?",
    workerModel: "worker-model",
    traceId: "worker-run-trace",
    turnId: "worker-turn-1",
    context: { objective: "Design a stable API", currentTask: "Review idempotency" },
    budgetKey: "run-1",
  });

  assert.equal(result.usage.callCount, 1);
  assert.equal(result.usage.inputTokens, 120);
  assert.equal(result.usage.outputTokens, 40);
  assert.equal(result.usage.reasoningTokens, 10);
  assert.equal(result.usage.cacheReadTokens, 25);
  assert.equal(result.usage.calls[0]?.premiumRequestMultiplier, 1.25);
  assert.equal(result.usage.totalPremiumRequestCost, 1.25);
  assert.equal(result.usage.totalNanoAiu, 1_500_000_000);
  assert.equal(result.usage.aiCreditsStatus, "complete");
  assert.equal(result.usage.aiCreditUsdEquivalent, 0.015);
  assert.equal(result.usage.usageSource, "session_rpc");
  assert.equal(events.find((event) => event.type === "completed")?.usage?.inputTokens, 120);
  const completedTrace = traceEvents.find((event) => (event as { type?: string }).type === "advisor.completed");
  assert.equal(traceEvents[0]?.traceId, "worker-run-trace");
  assert.equal(completedTrace?.traceId, "worker-run-trace");
  assert.equal(completedTrace?.usage?.modelCalls, 1);
  const startedEvent = events.find((event) => event.type === "started") as unknown as {
    traceId: string; turnId?: string; workerModel: string; sessionId?: string; startedAt: string;
  };
  const completedEvent = events.find((event) => event.type === "completed") as unknown as {
    traceId: string; turnId?: string; workerModel: string; sessionId?: string; startedAt: string; finishedAt?: string; durationMs?: number;
  };
  assert.equal(startedEvent.traceId, "worker-run-trace");
  assert.equal(startedEvent.turnId, "worker-turn-1");
  assert.equal(startedEvent.workerModel, "worker-model");
  assert.equal(startedEvent.sessionId, "advisor-session-1");
  assert.ok(startedEvent.startedAt);
  assert.equal(completedEvent.traceId, "worker-run-trace");
  assert.equal(completedEvent.sessionId, "advisor-session-1");
  assert.ok(completedEvent.finishedAt);
  assert.ok(completedEvent.durationMs !== undefined);
  assert.equal(await advisor.getBudgetUsage("run-1"), 1);
  assert.equal(await advisor.getNanoAiuBudgetUsage("run-1"), 1_500_000_000);

  const exhausted = await advisor.consult({
      question: "A second consultation",
      workerModel: "worker-model",
      context: { objective: "Design a stable API", currentTask: "Review idempotency" },
      budgetKey: "run-1",
    });
  assert.equal(exhausted.status, "budget_exhausted");
  await advisor.close();
});


test("Nano-AIU cost budget blocks later consultations after provider usage reaches the limit", async () => {
  let usageHandler: ((event: { data: unknown }) => void) | undefined;
  const session = {
    sessionId: "advisor-cost-session",
    on: (eventName: string, handler: (event: { data: unknown }) => void) => {
      if (eventName === "assistant.usage") usageHandler = handler;
    },
    sendAndWait: async () => {
      usageHandler?.({ data: { model: "advisor-model", inputTokens: 10, outputTokens: 5, copilotUsage: { totalNanoAiu: 200 } } });
      return { data: { content: JSON.stringify(response) } };
    },
    abort: async () => undefined,
    disconnect: async () => undefined,
  };
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => undefined,
    createSession: async () => session,
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  const advisor = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    maxNanoAiuPerRun: 150,
  });
  const request = {
    workerModel: "worker-model",
    question: "Review",
    context: { objective: "Goal", currentTask: "Task" },
    budgetKey: "cost-run",
  };
  const first = await advisor.consult(request);
  assert.equal(first.status, "completed");
  assert.equal(await advisor.getNanoAiuBudgetUsage("cost-run"), 200);
  const second = await advisor.consult(request);
  assert.equal(second.status, "budget_exhausted");
  if (second.status === "budget_exhausted") assert.equal(second.reason, "provider_cost");
  await advisor.close();
});


test("incomplete session billing subtotal fails closed for later Run consultations", async () => {
  let created = 0;
  const session = {
    sessionId: "partial-usage-session",
    on: () => () => undefined,
    sendAndWait: async () => ({ data: { content: JSON.stringify(response) } }),
    rpc: {
      usage: {
        getMetrics: async () => ({
          aiCreditsStatus: "partial",
          totalNanoAiu: 500_000_000,
          totalPremiumRequestCost: 1,
          modelMetrics: {},
        }),
      },
    },
    abort: async () => undefined,
    disconnect: async () => undefined,
  };
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => undefined,
    createSession: async () => { created += 1; return session; },
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  const advisor = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    maxNanoAiuPerRun: 2_000_000_000,
  });
  const first = await advisor.consult({
    workerModel: "worker-model",
    budgetKey: "partial-run",
    context: { objective: "Goal", currentTask: "Task" },
  });
  assert.equal(first.status, "completed");
  assert.equal(first.usage.aiCreditsStatus, "partial");
  assert.equal(first.usage.totalNanoAiu, 500_000_000);
  assert.equal(first.usage.aiCreditUsdEquivalent, undefined);
  assert.equal(await advisor.getNanoAiuBudgetUsage("partial-run"), 2_000_000_000);

  const second = await advisor.consult({
    workerModel: "worker-model",
    budgetKey: "partial-run",
    context: { objective: "Goal", currentTask: "Task" },
  });
  assert.equal(second.status, "budget_exhausted");
  assert.equal(second.reason, "provider_cost");
  assert.equal(created, 1);
  await advisor.close();
});
