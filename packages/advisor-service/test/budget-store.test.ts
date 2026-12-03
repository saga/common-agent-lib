import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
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
