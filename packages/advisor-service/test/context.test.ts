import assert from "node:assert/strict";
import test from "node:test";
import { AdvisorContextError, renderAdvisorContext, renderFullConversation } from "../src/context.js";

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


test("full conversation enforces message and character limits without truncation", () => {
  const messages = [
    { role: "user" as const, content: "First message" },
    { role: "assistant" as const, content: "Second message" },
  ];
  const rendered = renderFullConversation(messages, 1_000, 2);
  assert.match(rendered, /First message/);
  assert.match(rendered, /Second message/);
  assert.throws(() => renderFullConversation(messages, 1_000, 1), AdvisorContextError);
  assert.throws(() => renderFullConversation(messages, 10, 2), AdvisorContextError);
});

test("full conversation rejects invalid message roles and content", () => {
  assert.throws(
    () => renderFullConversation([{ role: "developer" as never, content: "not allowed" }], 1_000, 10),
    AdvisorContextError,
  );
  assert.throws(
    () => renderFullConversation([{ role: "user", content: 42 } as never], 1_000, 10),
    AdvisorContextError,
  );
});
