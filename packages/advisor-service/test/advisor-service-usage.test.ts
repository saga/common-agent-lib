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
  const advisor = new AdvisorService({
    createClient: () => client,
    maxConsultationsPerRun: 1,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    onEvent: (event) => { events.push(event); },
  });

  const result = await advisor.consult({
    question: "Should we change the API contract?",
    workerModel: "worker-model",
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
  assert.equal(result.usage.totalNanoAiu, 375_000_000);
  assert.equal(events.find((event) => event.type === "completed")?.usage?.inputTokens, 120);
  assert.equal(await advisor.getBudgetUsage("run-1"), 1);

  const exhausted = await advisor.consult({
      question: "A second consultation",
      workerModel: "worker-model",
      context: { objective: "Design a stable API", currentTask: "Review idempotency" },
      budgetKey: "run-1",
    });
  assert.equal(exhausted.status, "budget_exhausted");
  await advisor.close();
});
