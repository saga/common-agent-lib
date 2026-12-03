import assert from "node:assert/strict";
import test from "node:test";
import { AdvisorService, AdvisorBudgetExceededError } from "../src/advisor-service.js";
import type { CopilotClient, CopilotSession } from "@microsoft/copilot-sdk";

const answer = {
  recommendation: "accept",
  executiveSummary: "The decision is sound.",
  findings: [],
  alternatives: [],
  assumptions: [],
  unresolvedQuestions: [],
  confidence: 0.9,
};

function fakeClient() {
  const calls: Array<Record<string, unknown>> = [];
  const session = {
    sessionId: "advisor-session-1",
    on: () => () => undefined,
    sendAndWait: async (options: Record<string, unknown>) => {
      calls.push(options);
      return { data: { content: JSON.stringify(answer) } };
    },
    abort: async () => undefined,
    disconnect: async () => undefined,
  } as unknown as CopilotSession;
  const client = {
    start: async () => undefined,
    stop: async () => [],
    createSession: async (options: Record<string, unknown>) => {
      calls.push(options);
      return session;
    },
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  return { client, calls };
}

test("consultation creates an isolated tool-less Copilot session", async () => {
  const fake = fakeClient();
  const service = new AdvisorService({
    createClient: () => fake.client,
    defaultModel: "advisor-model",
  });
  const result = await service.consult({
    question: "Is this architecture decision sound?",
    context: { objective: "Choose an architecture", currentTask: "Review the boundary" },
    profile: "architect",
  });

  assert.equal(result.response.recommendation, "accept");
  assert.equal(result.model, "advisor-model");
  const sessionConfig = fake.calls[0]!;
  assert.deepEqual(sessionConfig.tools, { availableTools: [] });
  assert.equal(sessionConfig.model, "advisor-model");
  await service.close();
});

test("per-run consultation limit is enforced", async () => {
  const fake = fakeClient();
  const service = new AdvisorService({
    createClient: () => fake.client,
    maxConsultationsPerRun: 1,
  });
  const request = {
    question: "Review this decision",
    context: { objective: "Objective", currentTask: "Task" },
    budgetKey: "run-1",
  };
  await service.consult(request);
  await assert.rejects(() => service.consult(request), AdvisorBudgetExceededError);
  await service.close();
});
