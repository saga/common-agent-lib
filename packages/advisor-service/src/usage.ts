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
  const copilotUsage = isRecord(value.copilotUsage) ? value.copilotUsage : undefined;
  const totalNanoAiu = nonNegativeNumber(copilotUsage?.totalNanoAiu);
  if (totalNanoAiu !== undefined) call.totalNanoAiu = totalNanoAiu;
  if (typeof value.aiCreditsStatus === "string") call.aiCreditsStatus = value.aiCreditsStatus;
  return call;
}

type NumericUsageField = "inputTokens" | "outputTokens" | "reasoningTokens" | "cacheReadTokens" | "cacheWriteTokens" | "premiumRequestMultiplier" | "totalNanoAiu";

function sum(calls: readonly AdvisorUsageCall[], field: NumericUsageField): number | undefined {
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
    totalPremiumRequestCost: sum(calls, "premiumRequestMultiplier"),
    totalNanoAiu: sum(calls, "totalNanoAiu"),
  };
}


/**
 * Prefer the Copilot session's accumulated accounting snapshot when available.
 * The per-call events remain the source for individual calls; the session RPC
 * supplies the aggregate subtotal/completeness marker.
 */
export function summarizeAdvisorSessionUsage(
  calls: readonly AdvisorUsageCall[],
  snapshot: unknown,
): AdvisorUsageSummary {
  const perCall = summarizeAdvisorUsage(calls);
  if (!isRecord(snapshot)) {
    return calls.length ? { ...perCall, usageSource: "per_call_events" } : perCall;
  }

  const totalNanoAiu = nonNegativeNumber(snapshot.totalNanoAiu);
  const totalPremiumRequestCost = nonNegativeNumber(snapshot.totalPremiumRequestCost);
  const status = snapshot.aiCreditsStatus === "complete"
    || snapshot.aiCreditsStatus === "partial"
    || snapshot.aiCreditsStatus === "unavailable"
    ? snapshot.aiCreditsStatus
    : undefined;

  // GitHub billing defines one AI Credit as $0.01; the Copilot SDK reports
  // nano-AIU and documents the 1e9 nano-AIU per AI Credit conversion.
  // Only expose a USD-equivalent when the provider marks the aggregate complete.
  const aiCreditUsdEquivalent = status === "complete" && totalNanoAiu !== undefined
    ? (totalNanoAiu / 1_000_000_000) * 0.01
    : undefined;

  return {
    ...perCall,
    ...(totalNanoAiu === undefined ? {} : { totalNanoAiu }),
    ...(totalPremiumRequestCost === undefined ? {} : { totalPremiumRequestCost }),
    ...(status === undefined ? {} : { aiCreditsStatus: status }),
    ...(aiCreditUsdEquivalent === undefined ? {} : { aiCreditUsdEquivalent }),
    usageSource: "session_rpc",
  };
}
