import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { createAdvisorHttpServer } from "../src/http-server.js";
import type { AdvisorService } from "../src/advisor-service.js";

async function withServer<T>(
  service: AdvisorService,
  authorize: () => boolean,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = createAdvisorHttpServer(service, { authorize });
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
