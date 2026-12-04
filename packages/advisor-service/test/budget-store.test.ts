import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  AdvisorBudgetExceededError,
  InMemoryAdvisorBudgetStore,
  SqliteAdvisorBudgetStore,
} from "../src/budget-store.js";

test("in-memory budget counts attempts and rejects over-limit reservations", async () => {
  const store = new InMemoryAdvisorBudgetStore();
  assert.deepEqual(await store.reserve("run-1", 2), { used: 1, limit: 2 });
  assert.deepEqual(await store.reserve("run-1", 2), { used: 2, limit: 2 });
  await assert.rejects(store.reserve("run-1", 2), AdvisorBudgetExceededError);
  assert.equal(await store.getUsage("run-1"), 2);
  await store.reset("run-1");
  assert.equal(await store.getUsage("run-1"), 0);
});

test("SQLite budget survives store instances and enforces concurrent reservations atomically", async () => {
  const directory = mkdtempSync(join(tmpdir(), "advisor-budget-"));
  const databasePath = join(directory, "budgets.sqlite");
  const first = new SqliteAdvisorBudgetStore(databasePath);
  const second = new SqliteAdvisorBudgetStore(databasePath);
  try {
    await first.reserve("run-persistent", 1);
    await first.recordNanoAiu("run-persistent", 125_000_000);
    assert.equal(await second.getNanoAiuUsage("run-persistent"), 125_000_000);
    assert.equal(await second.getUsage("run-persistent"), 1);
    await assert.rejects(second.reserve("run-persistent", 1), AdvisorBudgetExceededError);

    await first.reset("run-persistent");
    const attempts = await Promise.allSettled([
      first.reserve("run-concurrent", 1),
      second.reserve("run-concurrent", 1),
    ]);
    assert.equal(attempts.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(attempts.filter((item) => item.status === "rejected").length, 1);
    assert.equal(await first.getUsage("run-concurrent"), 1);
  } finally {
    first.close();
    second.close();
    rmSync(directory, { recursive: true, force: true });
  }
});


test("SQLite budget enforces a single reservation across real child processes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "advisor-budget-process-"));
  const databasePath = join(directory, "budgets.sqlite");
  const modulePath = fileURLToPath(new URL("../src/budget-store.ts", import.meta.url));
  const script = `
    import { SqliteAdvisorBudgetStore } from ${JSON.stringify(modulePath)};
    const store = new SqliteAdvisorBudgetStore(process.argv[1], { busyTimeoutMs: 10000 });
    try {
      await store.reserve("shared-run", 1);
      process.stdout.write("reserved");
    } catch (error) {
      process.stdout.write(error?.name === "AdvisorBudgetExceededError" ? "exhausted" : "error:" + error?.message);
      if (error?.name !== "AdvisorBudgetExceededError") process.exitCode = 1;
    } finally {
      store.close();
    }
  `;
  const runChild = () => new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, databasePath], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve(stdout) : reject(new Error(stderr || `child exited ${code}`)));
  });
  try {
    const results = await Promise.all(Array.from({ length: 4 }, runChild));
    assert.equal(results.filter((value) => value === "reserved").length, 1);
    assert.equal(results.filter((value) => value === "exhausted").length, 3);
    const store = new SqliteAdvisorBudgetStore(databasePath);
    try { assert.equal(await store.getUsage("shared-run"), 1); }
    finally { store.close(); }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
