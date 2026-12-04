import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { createAdvisorHttpServer } from "../src/http-server.js";
import { AdvisorProfileError } from "../src/profiles.js";
import type { AdvisorService } from "../src/advisor-service.js";

async function withServer<T>(
  service: AdvisorService,
  authorize: () => boolean,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = createAdvisorHttpServer(service, { authorize, getBudgetKey: () => undefined });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  try {
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("health endpoint is available without exposing service details", async () => {
  const service = {} as unknown as AdvisorService;
  await withServer(service, () => false, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("consultation endpoint rejects unauthenticated callers", async () => {
  const service = {} as AdvisorService;
  await withServer(service, () => false, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/consult`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "test" }),
    });
    assert.equal(response.status, 401);
  });
});


test("HTTP budget key is derived by the host, not accepted from the caller", async () => {
  let receivedBudgetKey: string | undefined;
  const service = {
    consult: async (request: { budgetKey?: string }) => {
      receivedBudgetKey = request.budgetKey;
      return { consultationId: "consult-1" };
    },
  } as unknown as AdvisorService;
  const server = createAdvisorHttpServer(service, {
    authorize: () => true,
    getBudgetKey: (_request, body) => `principal-1:${String(body.runId)}`,
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/consult`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workerModel: "worker-model",
        question: "Review this decision",
        context: { objective: "Test", currentTask: "Verify quota scope" },
        runId: "run-7",
        budgetKey: "attacker-selected-key",
      }),
    });
    assert.equal(response.status, 200);
    assert.equal(receivedBudgetKey, "principal-1:run-7");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});


test("HTTP endpoint maps unknown profiles to 400 instead of advisor 502", async () => {
  const service = {
    consult: async () => { throw new AdvisorProfileError("typo"); },
  } as unknown as AdvisorService;
  const server = createAdvisorHttpServer(service, {
    authorize: () => true,
    getBudgetKey: () => undefined,
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/consult`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workerModel: "worker-model",
        question: "Review",
        context: { objective: "Goal", currentTask: "Task" },
        profile: "typo",
      }),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json() as { error: string }).error, "invalid_request");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test("HTTP full-conversation mode does not require a question or curated context", async () => {
  let received: unknown;
  const service = {
    consult: async (request: unknown) => { received = request; return { status: "advice_unavailable" }; },
  } as unknown as AdvisorService;
  const server = createAdvisorHttpServer(service, {
    authorize: () => true,
    getBudgetKey: () => undefined,
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/consult`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workerModel: "worker-model",
        contextMode: "full_conversation",
        conversation: [{ role: "user", content: "Review the current design." }],
      }),
    });
    assert.equal(response.status, 200);
    assert.equal((received as { question?: string }).question, undefined);
    assert.equal((received as { contextMode?: string }).contextMode, "full_conversation");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
