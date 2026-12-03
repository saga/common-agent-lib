import type {
  AdvisorFinding,
  AdvisorRecommendation,
  AdvisorResponse,
  AdvisorSeverity,
} from "./types.js";

export const ADVISOR_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "recommendation",
    "executiveSummary",
    "findings",
    "alternatives",
    "assumptions",
    "unresolvedQuestions",
    "confidence",
  ],
  properties: {
    recommendation: { type: "string", enum: ["accept", "reject", "revise", "insufficient_information"] },
    executiveSummary: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["severity", "issue", "evidence", "impact", "recommendation"],
        properties: {
          severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
          issue: { type: "string" },
          evidence: { type: "array", items: { type: "string" } },
          impact: { type: "string" },
          recommendation: { type: "string" },
        },
      },
    },
    alternatives: { type: "array", items: { type: "string" } },
    assumptions: { type: "array", items: { type: "string" } },
    unresolvedQuestions: { type: "array", items: { type: "string" } },
    confidence: { type: "number", minimum: 0, maximum: 1 },
  },
} as const;

const recommendations = new Set<AdvisorRecommendation>(["accept", "reject", "revise", "insufficient_information"]);
const severities = new Set<AdvisorSeverity>(["critical", "high", "medium", "low"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`Advisor response field '${field}' must be a string array.`);
  }
  return value as string[];
}

function parseFinding(value: unknown, index: number): AdvisorFinding {
  if (!isRecord(value)
    || typeof value.severity !== "string"
    || !severities.has(value.severity as AdvisorSeverity)
    || typeof value.issue !== "string"
    || typeof value.impact !== "string"
    || typeof value.recommendation !== "string") {
    throw new Error(`Advisor response finding ${index} is invalid.`);
  }
  return {
    severity: value.severity as AdvisorSeverity,
    issue: value.issue,
    evidence: stringArray(value.evidence, `findings[${index}].evidence`),
    impact: value.impact,
    recommendation: value.recommendation,
  };
}

/** Parse and validate the final structured response at the service boundary. */
export function parseAdvisorResponse(value: unknown): AdvisorResponse {
  let candidate = value;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim().replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\s*\`\`\`$/, "");
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      throw new Error("Advisor returned invalid JSON.");
    }
  }
  if (!isRecord(candidate)
    || typeof candidate.recommendation !== "string"
    || !recommendations.has(candidate.recommendation as AdvisorRecommendation)
    || typeof candidate.executiveSummary !== "string"
    || !Array.isArray(candidate.findings)
    || typeof candidate.confidence !== "number"
    || !Number.isFinite(candidate.confidence)
    || candidate.confidence < 0
    || candidate.confidence > 1) {
    throw new Error("Advisor response does not match the required response contract.");
  }

  return {
    recommendation: candidate.recommendation as AdvisorRecommendation,
    executiveSummary: candidate.executiveSummary,
    findings: candidate.findings.map(parseFinding),
    alternatives: stringArray(candidate.alternatives, "alternatives"),
    assumptions: stringArray(candidate.assumptions, "assumptions"),
    unresolvedQuestions: stringArray(candidate.unresolvedQuestions, "unresolvedQuestions"),
    confidence: candidate.confidence,
  };
}
