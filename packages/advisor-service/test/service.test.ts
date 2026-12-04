import assert from "node:assert/strict";
import test from "node:test";
import { AdvisorService } from "../src/advisor-service.js";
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
    listModels: async () => [{ id: "advisor-model" }],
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
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  const result = await service.consult({
    question: "Is this architecture decision sound?",
    workerModel: "worker-model",
    context: { objective: "Choose an architecture", currentTask: "Review the boundary" },
    profile: "architect",
  });

  assert.equal(result.status, "completed");
  if (result.status !== "completed") throw new Error("Expected completed result.");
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
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  const request = {
    question: "Review this decision",
    workerModel: "worker-model",
    context: { objective: "Objective", currentTask: "Task" },
    budgetKey: "run-1",
  };
  await service.consult(request);
  const exhausted = await service.consult(request);
  assert.equal(exhausted.status, "budget_exhausted");
  await service.close();
});


test("full conversation mode works without a question and preserves original messages", async () => {
  const fake = fakeClient();
  const service = new AdvisorService({
    createClient: () => fake.client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  const result = await service.consult({
    workerModel: "worker-model",
    contextMode: "full_conversation",
    conversation: [
      { role: "user", content: "We need to choose an authorization design." },
      { role: "assistant", content: "I propose a centralized policy decision point." },
    ],
    traceId: "trace-1",
    turnId: "turn-3",
  });
  assert.equal(result.status, "completed");
  const promptCall = fake.calls[1] as { prompt: string };
  assert.match(promptCall.prompt, /Full authorized conversation/);
  assert.match(promptCall.prompt, /centralized policy decision point/);
  await service.close();
});

test("startup rejects an Advisor model absent from the SDK model catalogue", async () => {
  const fake = fakeClient();
  const client = { ...fake.client, listModels: async () => [{ id: "other-model" }] } as unknown as CopilotClient;
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  await assert.rejects(service.start(), /not available in the Copilot SDK model catalogue/);
  await service.close();
});

test("constructor rejects auto routing and missing model-pair allowlist", () => {
  assert.throws(() => new AdvisorService({ advisorModel: "auto", modelPairs: [{ workerModel: "worker-model", advisorModel: "auto" }] }), /auto is not allowed/);
  assert.throws(() => new AdvisorService({ advisorModel: "advisor-model" }), /modelPairs/);
});

test("unapproved Worker/Advisor model pair is rejected before creating a session", async () => {
  const fake = fakeClient();
  const service = new AdvisorService({
    createClient: () => fake.client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "approved-worker", advisorModel: "advisor-model" }],
  });
  await assert.rejects(service.consult({
    workerModel: "other-worker",
    question: "Review",
    context: { objective: "Goal", currentTask: "Task" },
  }), /not approved/);
  assert.equal(fake.calls.length, 0);
  await service.close();
});


test("unknown profiles produce a typed client error", async () => {
  const fake = fakeClient();
  const service = new AdvisorService({
    createClient: () => fake.client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  await assert.rejects(service.consult({
    workerModel: "worker-model",
    question: "Review",
    context: { objective: "Goal", currentTask: "Task" },
    profile: "not-a-profile",
  }), { name: "AdvisorProfileError" });
  assert.equal(fake.calls.length, 0);
  await service.close();
});


test("close aborts, disconnects and explicitly deletes active sessions", async () => {
  let resolveCreated!: () => void;
  const created = new Promise<void>((resolve) => { resolveCreated = resolve; });
  let finishTurn!: (value: { data: { content: string } }) => void;
  let deleted = 0;
  let disconnected = 0;
  const session = {
    sessionId: "active-session",
    on: () => { resolveCreated(); return () => undefined; },
    sendAndWait: () => new Promise<{ data: { content: string } }>((resolve) => { finishTurn = resolve; }),
    abort: async () => { finishTurn({ data: { content: JSON.stringify(answer) } }); },
    disconnect: async () => { disconnected += 1; },
  } as unknown as CopilotSession;
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => [],
    createSession: async () => session,
    deleteSession: async () => { deleted += 1; },
  } as unknown as CopilotClient;
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  const pending = service.consult({
    workerModel: "worker-model",
    question: "Review",
    context: { objective: "Goal", currentTask: "Task" },
  });
  await created;
  await service.close();
  await pending;
  assert.ok(deleted >= 1);
  assert.ok(disconnected >= 1);
});


test("host provider classifier can identify an explicit redaction marker and retain usage", async () => {
  let usageHandler: ((event: { data: unknown }) => void) | undefined;
  const session = {
    sessionId: "redacted-session",
    on: (eventName: string, handler: (event: { data: unknown }) => void) => {
      if (eventName === "assistant.usage") usageHandler = handler;
    },
    sendAndWait: async () => {
      usageHandler?.({ data: { model: "advisor-model", inputTokens: 9, outputTokens: 0 } });
      // This marker is supplied by a host/provider adapter, not part of Copilot's SDK contract.
      return { data: { content: "[provider-redacted]" } };
    },
    abort: async () => undefined,
    disconnect: async () => undefined,
  } as unknown as CopilotSession;
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => [],
    createSession: async () => session,
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    classifyUnavailableResponse: (message) => {
      const content = (message as { data?: { content?: unknown } } | undefined)?.data?.content;
      return content === "[provider-redacted]" ? "redacted" : undefined;
    },
  });
  const result = await service.consult({
    workerModel: "worker-model",
    context: { objective: "Goal", currentTask: "Task" },
  });
  assert.equal(result.status, "advice_unavailable");
  if (result.status === "advice_unavailable") {
    assert.equal(result.reason, "redacted");
    assert.equal(result.usage.inputTokens, 9);
  }
  await service.close();
});

test("Copilot-shaped text response is not classified as redacted from undocumented boolean fields", async () => {
  const session = {
    sessionId: "copilot-shaped-session",
    on: () => () => undefined,
    sendAndWait: async () => ({ data: { redacted: true, content: JSON.stringify(answer) } }),
    abort: async () => undefined,
    disconnect: async () => undefined,
  } as unknown as CopilotSession;
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => [],
    createSession: async () => session,
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
  });
  const result = await service.consult({
    workerModel: "worker-model",
    context: { objective: "Goal", currentTask: "Task" },
  });
  assert.equal(result.status, "completed");
  await service.close();
});

test("aborted consultations emit correlated lifecycle and trace events", async () => {
  let abortHandler: ((event: { data: { reason: string } }) => void) | undefined;
  let idleHandler: ((event: { data: { aborted: boolean } }) => void) | undefined;
  const session = {
    sessionId: "aborted-session",
    on: (name: string, handler: (event: { data: { reason: string } | { aborted: boolean } }) => void) => {
      if (name === "abort") abortHandler = handler as (event: { data: { reason: string } }) => void;
      if (name === "session.idle") idleHandler = handler as (event: { data: { aborted: boolean } }) => void;
      return () => undefined;
    },
    sendAndWait: async () => {
      abortHandler?.({ data: { reason: "user_initiated" } });
      idleHandler?.({ data: { aborted: true } });
      throw new Error("turn aborted");
    },
    abort: async () => undefined,
    disconnect: async () => undefined,
  } as unknown as CopilotSession;
  const client = {
    start: async () => undefined,
    listModels: async () => [{ id: "advisor-model" }],
    stop: async () => [],
    createSession: async () => session,
    deleteSession: async () => undefined,
  } as unknown as CopilotClient;
  const events: Array<Record<string, unknown>> = [];
  const traces: Array<Record<string, unknown>> = [];
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    onEvent: (event) => { events.push(event); },
    onTraceEvent: (event) => { traces.push(event); },
  });
  const result = await service.consult({
    workerModel: "worker-model",
    traceId: "run-trace-1",
    turnId: "turn-7",
    context: { objective: "Goal", currentTask: "Task" },
  });
  assert.equal(result.status, "advice_unavailable");
  if (result.status === "advice_unavailable") assert.equal(result.reason, "aborted");
  assert.deepEqual(events.map((event) => event.type), ["started", "aborted"]);
  assert.equal(events[0]?.traceId, "run-trace-1");
  assert.equal(events[1]?.traceId, "run-trace-1");
  assert.equal(events[1]?.workerModel, "worker-model");
  assert.equal(events[1]?.sessionId, "aborted-session");
  assert.equal(events[1]?.turnId, "turn-7");
  assert.equal(traces[0]?.traceId, "run-trace-1");
  assert.equal(traces[1]?.traceId, "run-trace-1");
  assert.equal(traces[1]?.type, "advisor.aborted");
  await service.close();
});
