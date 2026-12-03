import assert from "node:assert/strict";
import test from "node:test";
import { AdvisorContextError, renderAdvisorContext } from "../src/context.js";

test("renders the supplied context and preserves evidence provenance", () => {
  const result = renderAdvisorContext({
    objective: "Design an advisor capability",
    currentTask: "Choose a consultation boundary",
    conversationContext: "Worker compared HTTP and A2A.",
    evidence: [{ id: "doc-1", source: "architecture-note", content: "Use an independent session." }],
    constraints: ["No internal package dependencies"],
  });
  assert.match(result, /Design an advisor capability/);
  assert.match(result, /architecture-note/);
  assert.match(result, /No internal package dependencies/);
});

test("does not silently truncate oversized context", () => {
  assert.throws(
    () => renderAdvisorContext({ objective: "Goal", currentTask: "Task", conversationContext: "x".repeat(20) }, 10),
    AdvisorContextError,
  );
});
