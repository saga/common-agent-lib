import assert from "node:assert/strict";
import test from "node:test";
import { parseAdvisorResponse } from "../src/response.js";

const valid = {
  recommendation: "revise",
  executiveSummary: "The proposal needs one change.",
  findings: [{
    severity: "high",
    issue: "The trust boundary is unclear.",
    evidence: ["Architecture note A"],
    impact: "A caller could bypass authorization.",
    recommendation: "Keep authorization in the host.",
  }],
  alternatives: ["Use a host-owned policy check."],
  assumptions: ["The Worker owns the business session."],
  unresolvedQuestions: [],
  confidence: 0.87,
};

test("validates structured advisor output", () => {
  assert.deepEqual(parseAdvisorResponse(JSON.stringify(valid)), valid);
});

test("rejects out-of-range confidence", () => {
  assert.throws(() => parseAdvisorResponse({ ...valid, confidence: 1.2 }));
});

test("accepts a JSON fenced response", () => {
  assert.deepEqual(parseAdvisorResponse("```json\n" + JSON.stringify(valid) + "\n```"), valid);
});
