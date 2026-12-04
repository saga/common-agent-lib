import assert from "node:assert/strict";
import test from "node:test";
import type { CopilotClient, CopilotSession, ToolInvocation } from "@microsoft/copilot-sdk";
import { AdvisorService } from "../src/advisor-service.js";
import { createConsultAdvisorTool } from "../src/tool.js";

const answer = {
  recommendation: "accept",
  executiveSummary: "The design is sound.",
  findings: [],
  alternatives: [],
  assumptions: [],
  unresolvedQuestions: [],
  confidence: 0.9,
};

test("custom tool forwards Copilot tool, Worker session, Run and turn correlation", async () => {
  let prompt = "";
  const session = {
    sessionId: "advisor-session",
    on: () => () => undefined,
    sendAndWait: async (options: { prompt: string }) => {
      prompt = options.prompt;
      return { data: { content: JSON.stringify(answer) } };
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

  const lifecycle: Array<Record<string, unknown>> = [];
  const traces: Array<Record<string, unknown>> = [];
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    onEvent: (event) => { lifecycle.push(event); },
    onTraceEvent: (event) => { traces.push(event); },
  });
  const tool = createConsultAdvisorTool(service, {
    getContext: async (_args, invocation) => {
      assert.equal(invocation.sessionId, "worker-session");
      return { objective: "Review an architecture", currentTask: "Check its trust boundary" };
    },
    getConversation: async (invocation) => {
      assert.equal(invocation.toolCallId, "tool-call-123");
      return [{ role: "user", content: "Authorized snapshot before this consultation." }];
    },
    getWorkerModel: (invocation) => {
      assert.equal(invocation.sessionId, "worker-session");
      return "worker-model";
    },
    getTraceId: (invocation) => `run:${invocation.sessionId}`,
    getTurnId: () => "worker-turn-4",
    getBudgetKey: (invocation) => `budget:${invocation.sessionId}`,
  });
  const invocation: ToolInvocation = {
    sessionId: "worker-session",
    toolCallId: "tool-call-123",
    toolName: "consult_advisor",
    arguments: { question: "Is the trust boundary sound?" },
  };

  const result = await tool.handler!({
    question: "Is the trust boundary sound?",
    contextMode: "full_conversation",
    // A tool caller must not be able to inject/replace the host-authorized transcript.
    conversation: [{ role: "user", content: "UNTRUSTED TRANSCRIPT INJECTION" }],
  } as never, invocation);
  assert.equal((result as { status: string }).status, "completed");
  assert.match(prompt, /Authorized snapshot before this consultation/);
  assert.doesNotMatch(prompt, /UNTRUSTED TRANSCRIPT INJECTION/);

  const started = lifecycle.find((event) => event.type === "started")!;
  const completed = lifecycle.find((event) => event.type === "completed")!;
  assert.equal(started.traceId, "run:worker-session");
  assert.equal(started.turnId, "worker-turn-4");
  assert.equal(started.toolCallId, "tool-call-123");
  assert.equal(started.workerSessionId, "worker-session");
  assert.equal(started.sessionId, "advisor-session");
  assert.equal(completed.toolCallId, "tool-call-123");
  assert.equal(completed.workerSessionId, "worker-session");
  assert.equal(completed.sessionId, "advisor-session");

  const completedTrace = traces.find((event) => event.type === "advisor.completed")!;
  assert.equal(completedTrace.traceId, "run:worker-session");
  assert.equal(completedTrace.sessionId, "worker-session");
  assert.equal((completedTrace.data as Record<string, unknown>).toolCallId, "tool-call-123");
  assert.equal((completedTrace.data as Record<string, unknown>).workerSessionId, "worker-session");
  assert.equal((completedTrace.data as Record<string, unknown>).advisorSessionId, "advisor-session");
  await service.close();
});


test("Worker tool cancellation aborts the independent Advisor session", async () => {
  const controller = new AbortController();
  let abortEvent: ((event: { data: { reason: string } }) => void) | undefined;
  let resolveStarted!: () => void;
  let rejectTurn!: (error: Error) => void;
  const started = new Promise<void>((resolve) => { resolveStarted = resolve; });
  let abortCalls = 0;
  const session = {
    sessionId: "cancelled-advisor-session",
    on: (name: string, handler: (event: { data: { reason: string } }) => void) => {
      if (name === "abort") abortEvent = handler;
      return () => undefined;
    },
    sendAndWait: async () => {
      resolveStarted();
      return new Promise((_resolve, reject) => { rejectTurn = reject; });
    },
    abort: async () => {
      abortCalls += 1;
      abortEvent?.({ data: { reason: "user_initiated" } });
      rejectTurn(new Error("Worker invocation cancelled"));
    },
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
  const service = new AdvisorService({
    createClient: () => client,
    advisorModel: "advisor-model",
    modelPairs: [{ workerModel: "worker-model", advisorModel: "advisor-model" }],
    onEvent: (event) => { events.push(event); },
  });
  const tool = createConsultAdvisorTool(service, {
    getContext: async () => ({ objective: "Review", currentTask: "Check cancellation" }),
    getWorkerModel: () => "worker-model",
  });
  const invocation: ToolInvocation = {
    sessionId: "worker-session",
    toolCallId: "tool-cancel-1",
    toolName: "consult_advisor",
    arguments: {},
    signal: controller.signal,
  };

  const pending = tool.handler!({ question: "Review cancellation" }, invocation);
  await started;
  controller.abort(new Error("Worker turn cancelled"));
  const result = await pending as { status: string; reason?: string };
  assert.equal(result.status, "advice_unavailable");
  assert.equal(result.reason, "aborted");
  assert.equal(abortCalls, 1);
  assert.equal(events.find((event) => event.type === "aborted")?.toolCallId, "tool-cancel-1");
  await service.close();
});
