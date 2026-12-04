import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeAdvisorUsageCall,
  summarizeAdvisorSessionUsage,
  summarizeAdvisorUsage,
} from "../src/usage.js";

test("normalizes Copilot assistant.usage and preserves provider-reported values", () => {
  const call = normalizeAdvisorUsageCall({
    model: "gpt-5.4",
    inputTokens: 100,
    outputTokens: 30,
    reasoningTokens: 12,
    cacheReadTokens: 20,
    cacheWriteTokens: 5,
    cost: 1.5,
    aiCreditsStatus: "reported",
    copilotUsage: { totalNanoAiu: 250_000_000 },
  });
  assert.deepEqual(call, {
    model: "gpt-5.4",
    inputTokens: 100,
    outputTokens: 30,
    reasoningTokens: 12,
    cacheReadTokens: 20,
    cacheWriteTokens: 5,
    premiumRequestMultiplier: 1.5,
    totalNanoAiu: 250_000_000,
    aiCreditsStatus: "reported",
  });
});

test("aggregates only reported fields and does not invent monetary cost", () => {
  const summary = summarizeAdvisorUsage([
    { model: "gpt-5.4", inputTokens: 100, outputTokens: 20, premiumRequestMultiplier: 1 },
    { model: "gpt-5.4", inputTokens: 50, outputTokens: 10, premiumRequestMultiplier: 0.5 },
  ]);
  assert.equal(summary.callCount, 2);
  assert.equal(summary.inputTokens, 150);
  assert.equal(summary.outputTokens, 30);
  assert.equal(summary.totalPremiumRequestCost, 1.5);
  assert.equal(summary.totalNanoAiu, undefined);
  assert.equal("costUsd" in summary, false);
});

test("keeps missing usage metrics unknown", () => {
  const summary = summarizeAdvisorUsage([normalizeAdvisorUsageCall({ model: "unknown-model" })!]);
  assert.equal(summary.callCount, 1);
  assert.equal(summary.inputTokens, undefined);
  assert.equal(summary.outputTokens, undefined);
});


test("session billing snapshot exposes USD-equivalent only for complete provider accounting", () => {
  const calls = [{ model: "gpt-5.4", inputTokens: 10, outputTokens: 5, totalNanoAiu: 100_000_000 }];
  const complete = summarizeAdvisorSessionUsage(calls, {
    aiCreditsStatus: "complete",
    totalNanoAiu: 1_500_000_000,
    totalPremiumRequestCost: 1.25,
  });
  assert.equal(complete.totalNanoAiu, 1_500_000_000);
  assert.equal(complete.totalPremiumRequestCost, 1.25);
  assert.equal(complete.aiCreditsStatus, "complete");
  assert.equal(complete.aiCreditUsdEquivalent, 0.015);
  assert.equal(complete.usageSource, "session_rpc");

  const partial = summarizeAdvisorSessionUsage(calls, {
    aiCreditsStatus: "partial",
    totalNanoAiu: 1_500_000_000,
  });
  assert.equal(partial.totalNanoAiu, 1_500_000_000);
  assert.equal(partial.aiCreditsStatus, "partial");
  assert.equal(partial.aiCreditUsdEquivalent, undefined);
});
