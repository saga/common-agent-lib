import type { AdvisorUsageCall, AdvisorUsageSummary } from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Normalize the Copilot SDK assistant.usage payload without inventing missing metrics. */
export function normalizeAdvisorUsageCall(value: unknown): AdvisorUsageCall | undefined {
  if (!isRecord(value)) return undefined;
  const call: AdvisorUsageCall = {};
  if (typeof value.model === "string" && value.model.length > 0) call.model = value.model;

  const fields = [
    ["inputTokens", "inputTokens"],
    ["outputTokens", "outputTokens"],
    ["reasoningTokens", "reasoningTokens"],
    ["cacheReadTokens", "cacheReadTokens"],
    ["cacheWriteTokens", "cacheWriteTokens"],
    ["cost", "premiumRequestMultiplier"],
  ] as const;

  for (const [source, target] of fields) {
    const parsed = nonNegativeNumber(value[source]);
    if (parsed !== undefined) Object.assign(call, { [target]: parsed });
  }
  return call;
}

function sum(calls: readonly AdvisorUsageCall[], field: keyof Omit<AdvisorUsageCall, "model">): number | undefined {
  const values = calls
    .map((call) => call[field])
    .filter((value): value is number => typeof value === "number");
  return values.length ? values.reduce((total, value) => total + value, 0) : undefined;
}

/** Aggregates reported usage. Cache tokens are subsets of inputTokens and must not be added again. */
export function summarizeAdvisorUsage(calls: readonly AdvisorUsageCall[]): AdvisorUsageSummary {
  return {
    callCount: calls.length,
    calls: [...calls],
    inputTokens: sum(calls, "inputTokens"),
    outputTokens: sum(calls, "outputTokens"),
    reasoningTokens: sum(calls, "reasoningTokens"),
    cacheReadTokens: sum(calls, "cacheReadTokens"),
    cacheWriteTokens: sum(calls, "cacheWriteTokens"),
    premiumRequestMultiplier: sum(calls, "premiumRequestMultiplier"),
  };
}
