# Advisor-Service Review Action Plan

基于对六项外部审核建议的复核，按以下顺序实施。所有完成项必须有测试或明确记录的外部限制；每个阶段更新本文件。

## P0 — Correctness and trust boundaries

- [x] **P0.1 Explicit Advisor model and model-pair policy**
  - Require explicit `advisorModel`; reject empty values and `auto`.
  - Require a host-configured worker/advisor pair allowlist; reject unapproved pairs before creating a session.
  - Validate the Advisor model against the Copilot SDK model catalogue when the service starts.
  - Ensure profile overrides cannot bypass the configured Advisor model/pair policy.
- [x] **P0.2 Full conversation context**
  - Add `curated` and `full_conversation` modes.
  - Make `question` optional; preserve it as an additional review focus.
  - Accept host-supplied original conversation messages, enforce size limits, and treat all messages as untrusted data.
  - Keep authorization, filtering and secret redaction at the host boundary.
- [x] **P0.3 Correct profile, usage and lifecycle behavior**
  - Add typed profile errors and map unknown profiles to HTTP 400.
  - Preserve per-call premium-request multipliers; expose the SDK-compatible aggregate field without mislabelling it.
  - Ensure `close()` aborts, disconnects and deletes every active ephemeral session before stopping the owned client.
- [x] **P0.4 SQLite concurrency**
  - Enable WAL and configurable `busy_timeout` for budget storage.
  - Add a real child-process contention test against one shared database file.

## P1 — Resilience, accounting and observability

- [x] **P1.1 Explicit consultation outcomes**
  - Return `completed`, `advice_unavailable`, or `budget_exhausted` for expected consultation outcomes.
  - Distinguish provider-redacted content, refusal, invalid/unstructured response and upstream unavailability.
  - Preserve consultation metadata and all usage collected before the unavailable outcome.
  - Do not turn programming errors or authorization failures into successful-looking advice results.
- [x] **P1.2 Cost budget**
  - Keep consultation-count limits separate from provider-cost limits.
  - Add provider/unit-aware budgets (initially Copilot Nano-AIU); never label AI credits as USD.
  - Reject subsequent consultations with a typed budget-exhausted outcome.
  - Document that post-call usage is not a strict pre-call hard cap; use conservative reservations only where a defensible estimate exists.
- [x] **P1.3 Run-level usage integration**
  - Emit trace-correlated Advisor usage events through a provider-neutral sink compatible with `@saga/agent-tracing`.
  - Preserve per-call model, token, premium-request multiplier and Nano-AIU data.
  - Provide a Run-level query/aggregation example using the shared `traceId`; keep Worker and Advisor subtotals distinct.
  - Avoid adding a second usage database or coupling this package to another `@saga/*` package.
- [x] **P1.4 HTTP and tool contract**
  - Map expected errors/outcomes to stable HTTP status and response bodies.
  - Ensure Tool adapters return machine-readable outcomes instead of opaque thrown errors for budget exhaustion and unavailable advice.

## P2 — Documentation and verification

- [x] Update API examples, migration notes and deployment boundaries.
- [ ] Re-run Advisor build, typecheck and tests, plus relevant agent-tracing tests on the latest `main`. [CI run #139](https://github.com/saga/common-agent-lib/actions/runs/47308761919) confirmed build and typecheck pass at `ec419d47`; its 3 test failures were fixed in later commits, but no fresh run covers the latest code yet.
- [ ] Run dedicated GitHub Actions CI and inspect job logs (no workflow run is currently associated with the latest Contents-API commits).
- [x] Changes committed directly to `main`; record remaining verification limitations below.

## Design constraints

- Advisor remains an independent, tool-less consultation capability; it does not execute Worker actions.
- Full conversation is host-provided and host-authorized, never scraped from another runtime session by Advisor-Service.
- Model capability superiority is not inferred from model-name strings; the host allowlist is the authority.
- Provider cost units are never mixed or converted without a provider-defined conversion.
- Expected Advisor unavailability must not force a Worker turn to fail, but policy/security failures must remain explicit.


## Current implementation notes

- Model superiority is not automatically inferred: the host supplies the exact approved Worker/Advisor pairs. The service verifies the Advisor model exists in the Copilot SDK catalogue at `start()`.
- Full conversation is supplied by the host and is not fetched from another runtime session. The host remains responsible for authorization and redaction.
- Nano-AIU is the only provider-cost budget currently implemented. It is a post-usage observed ceiling, not a strict pre-call USD cap; concurrent in-flight consultations may cross the threshold.
- Redaction/refusal outcomes are emitted only when the provider response carries an explicit marker understood by the adapter. Generic malformed output maps to `unstructured_response`.
- Usage is emitted through a provider-neutral trace callback; no duplicate usage database or direct `@saga/agent-tracing` dependency was introduced. The service prefers experimental session-level Copilot usage metrics when available; incomplete session accounting fails closed for configured Run budgets, while USD-equivalent output requires an explicit complete status.
- Validation status as of 2026-12-04: GitHub Actions Advisor Service CI run #139 on commit `ec419d47` completed `npm ci`, build and typecheck successfully, but 3 of 35 tests failed. The failures were test-fixture/request issues: two fake sessions overwrote the `assistant.usage` listener when the service registered additional SDK listeners, and one HTTP test omitted the now-required `workerModel`. These were corrected on later `main` commits (`770b16c`, `3c389e6`, `15ce2b7`). No workflow run is associated with the latest commits yet, so the fixes and subsequent A1/A3/A5 changes still need a fresh CI run. Do not treat tests as passing until that run completes.

## External reference review — Anthropic Managed Agents "Consult an Advisor"

Source: [Advisor: let a working agent consult a stronger model mid-turn](https://platform.claude.com/cookbook/managed-agents-cma-consult-an-advisor)  
Published: 2026-07-23; reviewed: 2026-12-04.

### What the cookbook actually implements

The cookbook uses Anthropic Managed Agents' native advisor roster entry (`multiagent.agents: { type: "advisor", model: ... }`), not a separately-created agent exposed through an application-defined tool. The platform automatically provides a no-argument `advisor` tool to the primary thread; the advisor sees the conversation up to the consultation point, returns guidance, and the primary model resumes. The advisor is represented as a short-lived thread on the primary session event stream.

The cookbook demonstrates four platform-specific behaviors that matter architecturally:

1. **Native consultation lifecycle:** `session.thread_created`, running/status events, `agent.thread_message_received`, idle and terminated events identify each advisor consultation. The advisor thread is a first-class observable child thread, with its own thread ID and status.
2. **Provider-priced usage:** retrieve the advisor thread and read its input/output tokens and `usage.list_cost`; the session-level usage already includes advisor spend. This provides a provider-reported USD list-cost value rather than requiring the application to maintain a model price table.
3. **Session spend ceiling:** the example sets a USD `session.budget.max_list_cost`. The cookbook explicitly notes there is no separate per-consultation cap; the session budget bounds aggregate spend.
4. **Redaction as a normal delivery variant:** an advisor delivery can contain a `redacted` content block instead of text. The thread lifecycle and usage remain observable, and the primary agent can still use the advice even when the application cannot read it. The advisor's private reasoning is not exposed.

The cookbook also shows that an advisor can coexist in the same roster with specialist agents, while only the primary coordinator can consult it. The advisor is fixed for sessions created from that agent configuration; changing the roster affects later sessions.

### Comparison with this package

| Capability | Anthropic cookbook | Current `@saga/advisor-service` | Assessment |
|---|---|---|---|
| Invocation | Platform-provided no-input advisor tool | Worker invokes an application-defined Copilot custom tool | Different integration model; current design is portable and intentional |
| Context | Platform supplies conversation-so-far automatically | Host explicitly supplies curated context or an authorized transcript | Current host boundary is safer for cross-runtime authorization; verify snapshot timing |
| Lifecycle | Advisor thread appears on primary session event stream with thread ID/status | Separate Copilot session with correlated lifecycle/trace events, toolCallId, Worker session ID and Advisor session ID | Operational correlation is implemented; no native parent-stream child-thread lifecycle |
| Usage | Per-advisor-thread token usage and provider-reported USD list cost; session total includes advisor | Per-call Copilot usage plus session RPC aggregate, completeness status and AI-credit USD-equivalent when complete | Aggregate accounting is implemented; USD value is a billing-derived equivalent, not Anthropic-style list_cost or an invoice |
| Spend limit | Session-level USD `max_list_cost` | Run-level observed Nano-AIU budget; Copilot per-session soft cap not enabled | Still a gap: Run-level concurrent calls may overshoot; native soft cap has a minimum and user-decision flow |
| Redaction | Explicit `redacted` content block is a normal event payload | Copilot public SDK response is text; optional host classifier can recognize an explicit host/provider marker | Native Anthropic-style redaction is not exposed by Copilot; do not infer it from text or undocumented flags |
| Specialist roster | Advisor can coexist with specialist agents in a native coordinator roster | Advisor is called as a tool; specialist orchestration remains with the host Worker | Not a missing core feature; host-level composition is deliberate |
| Retention | Advisor thread remains retrievable until session cleanup/archive | Ephemeral Copilot session is deleted after consultation | Different privacy/retention trade-off; retain trace metadata/result only if host audit policy requires it |

### Remaining work — ordered by value

- [x] **A1 — Consultation lifecycle telemetry (P1, implementation complete; CI pending).** Verified the Copilot SDK streaming event contract and added `started` after session creation plus one terminal `completed`/`failed`/`aborted` event (pre-session failures emit only a terminal event). Events now carry consultation ID, stable Run/trace ID, optional turn ID, Copilot `toolCallId`, Worker session ID and optional Worker agent ID, Worker model, Advisor model, timestamps, duration and Advisor session ID when available. The custom-tool adapter reads tool/session/agent identity from the SDK's `ToolInvocation`, forwards its cancellation signal to the Advisor session, and lets host callbacks supply the application Run trace ID and Worker turn ID. Trace events use the same stable trace ID, index the Worker session/agent at the top level for normal trace filtering, and preserve the distinct Advisor session ID in event data. SDK `abort` events, `session.idle.aborted`, request cancellation and service shutdown are distinguished from ordinary upstream failures. No Anthropic thread event names or native-child-thread semantics were copied.
- [x] **A2 — Redaction/refusal contract (P1, SDK contract verified; native signal unavailable).** Inspected the Copilot SDK generated `AssistantMessageData` contract: its response content is a string and it does not define an Anthropic-style redacted content block or a standard refusal flag. Removed inference from undocumented `redacted`/`refusal` boolean properties. The host classifier remains the only path for explicit provider/host markers; tests cover that extension point and prove an unknown boolean property is not treated as a Copilot signal. Without an explicit marker, empty/malformed structured content remains `unstructured_response`. Do not claim native Copilot redaction/refusal detection unless a future SDK contract adds it.
- [x] **A3 — Provider-reported session accounting and billing equivalent (implementation complete; CI pending).** The Copilot SDK exposes experimental `session.rpc.usage.getMetrics()` with session-wide `totalNanoAiu`, `totalPremiumRequestCost`, per-model metrics and an `aiCreditsStatus` completeness marker. Advisor-Service now snapshots it before deleting the session, prefers its aggregate AI-credit subtotal over summed per-call event values, and preserves `complete`/`partial`/`unavailable`. It computes `aiCreditUsdEquivalent` only for complete accounting, using GitHub's published AI-credit USD rate and the SDK's nano-AIU scaling; it is explicitly not an invoice amount. If a Run budget is configured and the session-RPC completeness marker is partial, unavailable or missing, the visible result retains the reported subtotal but the budget store fails closed by treating the remaining Run budget as consumed. If the experimental RPC is unavailable, the service falls back to per-call events and does not invent USD cost. No model-price table is hard-coded.
- [ ] **A4 — Per-session soft limit vs Run-wide budget (research complete; implementation intentionally deferred).** Copilot supports `sessionLimits.maxAiCredits`, but it is a **soft** per-session cap: usage is checked after model calls, so one response may exceed it before the runtime blocks the next call. The generated SDK contract requires at least 30 AI Credits, and exhaustion enters a user-decision flow. That is not a strict cap, cannot replace the Run-wide Nano-AIU budget, and does not safely fit a tool-less Advisor that must not stop for human input. Keep the current observed Run budget and concurrent-overshoot caveat. Revisit only if the SDK exposes a non-interactive automatic-cancel mode or a defensible host-controlled exhaustion handler.
- [ ] **A5 — Test the full-conversation snapshot boundary (P2).** The tool adapter now passes the SDK `ToolInvocation` to host context/transcript/model/budget callbacks, including `sessionId`, `toolCallId` and optional `agentId`; a test proves that caller-supplied conversation arguments cannot replace the host transcript. Unit tests also cover full-conversation message/character limits, invalid roles/content and rejection of caller-supplied transcript injection. Still required: an integration test against the real Worker host proving that `getConversation` uses `toolCallId` as an exact snapshot watermark, excludes later messages, applies authorization/redaction before return, and remains correct under concurrent turns and transcript mutation.
- [x] **A6 — Advisor model selection scope (P2, decision complete).** Keep the Advisor model fixed per service instance, matching the cookbook's fixed roster configuration and preserving the explicit model-pair policy. If the host later needs multiple Advisor tiers, instantiate separately configured Advisor services/tools; do not let a Worker select arbitrary models or introduce per-Run model switching without a concrete use case.
- [x] **A7 — Specialist composition and retention trade-offs (P2, documentation complete).** README now states that specialist delegation remains with the Worker/coordinator, Advisor remains tool-less, each ephemeral Advisor session is deleted after result/usage collection, and durable results/traces are retained only by host policy.


### Follow-up findings from the Copilot SDK contract review

- The SDK's generated `AssistantMessageData` exposes `content: string`, plus metadata such as model/message IDs, reasoning blocks and provider-tagged server tools. It does not expose a typed `redacted` content block or a standard refusal discriminator. See [Copilot SDK generated session event types](https://github.com/microsoft/copilot-sdk/blob/main/nodejs/src/generated/session-events.ts) and [streaming event documentation](https://github.com/microsoft/copilot-sdk/blob/main/docs/features/streaming-events.md).
- The SDK does expose an `abort` event with a finite abort reason. Advisor-Service now records this as an `aborted` lifecycle outcome, separate from ordinary upstream failures.
- The SDK documents `assistant.usage` as an ephemeral per-model-call event. This package still needs a later A3/A4 investigation into its session usage RPC and model price catalog; per-call token/credit usage alone is not authoritative monetary cost or a server-enforced spend cap.
- Anthropic's redacted delivery behavior is provider-specific: the working model can still use the full advice while the application receives a redacted placeholder. Copilot's public SDK contract does not currently provide an equivalent application-visible typed block. Do not emulate it by guessing at string contents.


### Copilot cost and budget references

- [Copilot SDK usage and billing metrics](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing): `session.usage.getMetrics` is the session-wide aggregate; `aiCreditsStatus` distinguishes complete, partial and unavailable accounting. The RPC is experimental and the SDK cautions against treating missing/incomplete totals as zero.
- [GitHub Copilot billing](https://docs.github.com/en/billing/concepts/product-billing/github-copilot-billing): one AI Credit is valued at USD $0.01. The SDK usage guide demonstrates nano-AIU scaling by (10^9); Advisor-Service only exposes a USD-equivalent when the provider marks the aggregate complete and does not represent it as an invoice amount.
- [Copilot SDK session limits](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/session-limits): `maxAiCredits` is a soft session cap checked after model calls; one response can overshoot. The generated contract currently sets a 30-credit minimum and exposes an exhausted-budget user-decision flow.

### Explicitly not porting from the cookbook

- Do not add Anthropic beta headers, Managed Agents roster payloads, Anthropic event names, or Anthropic-specific thread APIs to this Copilot SDK package.
- Do not make the Advisor a tool executor or give it Worker business-action permissions.
- Do not add specialist orchestration to Advisor-Service; keep it with the host Worker/coordinator.
- Do not promise the advisor can read advice that the provider redacts from the application event stream.
- Do not claim exact USD spend or a strict hard cap unless the Copilot provider/runtime exposes authoritative cost and enforcement semantics.

### Review conclusion

The core consultation pattern is already present: a Worker can escalate a difficult decision to a separately isolated, more capable, tool-less Advisor and receive structured guidance. The main remaining gaps are not the basic consultation capability; they are **operational equivalence**: lifecycle observability, exact provider redaction handling, authoritative cost reporting and defensible spend enforcement. A5 (conversation snapshot correctness) is also important because full transcript access is a security boundary. A6 and specialist-roster support are conditional host-orchestration choices, not blockers for the current package.

