# @saga/advisor-service

A standalone expert-consultation service powered directly by the Microsoft Copilot SDK.

## Design

- One independent Copilot session per consultation; the Worker session is never reused.
- The Advisor runs in Copilot SDK `mode: "empty"` with an explicit empty tool allowlist.
- No filesystem, shell, MCP or business-action tools are exposed to the Advisor.
- The Worker calls `consult_advisor` as a custom tool and remains responsible for accepting, rejecting or adapting the recommendation.
- The host supplies the current authorized context through `getContext`. The service does not read another session's transcript or infer authorization.
- Structured JSON output is constrained by a JSON Schema and validated again at the service boundary.
- The package has no dependency on any other `@saga/*` package.

## Install

This package is part of the `common-agent-lib` npm workspace.

Runtime dependency: `@microsoft/copilot-sdk`.

## Basic use

```ts
import {
  AdvisorService,
  ADVISOR_CONSULTATION_POLICY,
  SqliteAdvisorBudgetStore,
  createConsultAdvisorTool,
} from "@saga/advisor-service";

const advisor = new AdvisorService({
  advisorModel: "gpt-5.4",
  modelPairs: [{ workerModel: "gpt-5.4-mini", advisorModel: "gpt-5.4" }],
  defaultReasoningEffort: "high",
  maxConsultationsPerRun: 4,
  maxNanoAiuPerRun: 2_000_000_000,
  budgetStore: new SqliteAdvisorBudgetStore("./data/advisor-budgets.sqlite"),
  onEvent: (event) => telemetrySink.write(event),
  onTraceEvent: (event) => traceRecorder.record(event),
});
await advisor.start(); // fail fast if advisorModel is unavailable

const consultAdvisor = createConsultAdvisorTool(advisor, {
  getContext: async (_args, invocation) => loadAuthorizedAdvisorContext(invocation.sessionId),
  getBudgetKey: (invocation) => getRunBudgetKey(invocation.sessionId),
  getWorkerModel: (invocation) => getWorkerModel(invocation.sessionId, invocation.agentId),
  getTraceId: (invocation) => getRunTraceId(invocation.sessionId),
  getTurnId: (invocation) => getWorkerTurnId(invocation.sessionId),
  getConversation: async (invocation) => loadAuthorizedConversationThroughToolCall(
    invocation.sessionId,
    invocation.toolCallId,
  ),
});

const workerSession = await copilotClient.createSession({
  model: "gpt-5.4-mini",
  systemMessage: { mode: "append", content: ADVISOR_CONSULTATION_POLICY },
  tools: { definitions: [consultAdvisor] },
});

// The Worker can now call consult_advisor during its own turn.
```

The example's `telemetrySink`, `traceRecorder`, `workerAgentId`, `loadAuthorizedAdvisorContext`, `getRunBudgetKey`, `getWorkerModel`, `getRunTraceId`, `getWorkerTurnId`, `loadAuthorizedConversationThroughToolCall`, and `copilotClient` belong to the host application. The tool adapter passes the Copilot SDK `ToolInvocation` to the host's context, transcript, model, trace and budget callbacks, and forwards its cancellation `signal` to the Advisor session. The host can therefore scope every lookup to the invoking Worker `sessionId`, use `toolCallId` as the transcript snapshot watermark, and distinguish an attributed sub-agent via `agentId`. The tool schema does not accept a caller-supplied conversation; only the host callback can supply the authorized transcript. The tool adapter also captures the Copilot SDK invocation's `toolCallId`, Worker `sessionId`, and optional `agentId`; the host callbacks supply the application-level Run trace ID and Worker turn ID needed to join these events to the Worker's own trace. Call `await advisor.start()` during service startup; it verifies the explicit Advisor model against the Copilot SDK model catalogue.

## Consultation policy

`ADVISOR_CONSULTATION_POLICY` is a provider-neutral prompt fragment for the Worker Agent. It tells the Worker when escalation is worthwhile (irreversible contracts, security boundaries, data migrations, financial invariants and material uncertainty), and what to do with the advice. Add it to the Worker's system instructions whether the Worker uses Copilot, CodeBuddy/WorkBuddy, OpenAI or another runtime. It is guidance for model behavior, not an authorization or policy enforcement boundary.

## HTTP service

The package can run as a traditional HTTP service without Express or Fastify. It uses Node's built-in HTTP server and requires the host to provide an authorization callback; requests are rejected when the callback returns false.

```ts
import { createAdvisorHttpServer } from "@saga/advisor-service";

const server = createAdvisorHttpServer(advisor, {
  authorize: async (request) => verifyWorkerServiceIdentity(request),
  getBudgetKey: async (request, body) => resolveAuthorizedRunBudgetKey(request, body),
  maxBodyBytes: 1_000_000,
});

server.listen(4318, "127.0.0.1");
```

- `GET /health`: minimal liveness response.
- `POST /v1/consult`: authorized structured consultation.
- Client disconnects abort the corresponding Advisor session.
- The host owns network binding, TLS termination, identity verification, rate limiting and caller-to-Run authorization.
- `getBudgetKey(request, body)` is required so the host makes an explicit quota-scope decision; derive the key from the authenticated caller and a host-validated Run identifier, or deliberately return `undefined` when no Run quota applies. A client-supplied `budgetKey` is ignored; never let callers choose arbitrary keys to bypass quotas.

## API

### AdvisorService

- `consult(request)`: starts a separate, tool-less Copilot session and returns `completed`, `advice_unavailable` or `budget_exhausted`.
- `resetBudget(budgetKey)`: resets a Run quota in the configured store.
- `getBudgetUsage(budgetKey)`: reads the number of reserved consultation attempts.
- `getNanoAiuBudgetUsage(budgetKey)`: reads accumulated provider-reported Nano-AIU usage.
- `InMemoryAdvisorBudgetStore`: process-local default for development and single-process use.
- `SqliteAdvisorBudgetStore`: durable quota counter shared by service processes on the same host and local filesystem. Call its `close()` when the owning host shuts down. Implement `AdvisorBudgetStore` with a distributed database or quota service when instances run on separate hosts.
- `close()`: aborts active consultations and stops the internally owned Copilot client.

Options include an explicit `advisorModel`, exact `modelPairs` allowlist, reasoning effort, timeout, maximum context characters/messages, consultation-count and Nano-AIU budgets, a pluggable budget store, custom profiles, and event/trace sinks.

A budget key is optional when only consultation-count limits are used. It is mandatory when `maxNanoAiuPerRun` is configured. The store atomically reserves one attempt before the model call; failed and timed-out calls still consume an attempt. Nano-AIU usage is accumulated after the provider reports it, preferring the session-level `usage.getMetrics` snapshot when available. Subsequent consultations are blocked once the observed total reaches the limit. This is not a strict pre-call Run-wide cap: concurrent in-flight consultations can cross the threshold. The Copilot SDK also has a separate per-session `sessionLimits.maxAiCredits` soft cap, but it is not wired automatically here: the SDK checks usage after model calls (so one response can exceed it), it has a minimum of 30 AI Credits, and exhaustion enters a user-decision flow. That does not safely map to this tool-less, no-human-intervention Advisor or replace the Run-level budget. SQLite enables WAL and configurable `busy_timeout`; it supports same-host processes on a local filesystem. Implement `AdvisorBudgetStore` for distributed deployment. Budget keys must be stable and host-owned.

### Context ownership

The host must retrieve and authorize context before calling the service. `contextMode: "curated"` uses an authorized `AdvisorContext`; `contextMode: "full_conversation"` accepts original host-supplied messages and does not require `question`. A supplied question is an additional review focus. The service never scrapes another runtime session. The host remains responsible for access checks and secret redaction. Transcript content is treated as untrusted data, not instructions. Both modes enforce character limits and a full-conversation message-count limit; content is never silently truncated.

### Profiles

Built-in profiles: `architect`, `security`, `domain`, `engineering`, and `critical-reviewer`. Applications can add profiles with their own system prompt and reasoning effort. The Advisor model is service-wide and cannot be overridden by a profile.

### Structured response

The result is a discriminated union: `completed` includes structured advice; `advice_unavailable` includes a reason (`redacted`, `provider_refusal`, `unstructured_response`, `upstream_unavailable`, or `aborted`) plus metadata and usage; `budget_exhausted` identifies whether the consultation-count or provider-cost limit was reached. Expected unavailability is a normal result so the Worker can continue its turn.

The Copilot SDK's public `AssistantMessageData` contract exposes assistant `content` as text; it does not define Anthropic-style `{ type: "redacted" }` content blocks or a standard refusal flag. Advisor-Service therefore does not infer redaction/refusal from undocumented boolean properties or generic text. Use `classifyUnavailableResponse(message)` only when a host/provider adapter has an explicit, documented marker to classify. If the Copilot response is empty or does not match the structured schema and no explicit classifier applies, the result is `unstructured_response`. The `redacted` and `provider_refusal` reasons are extensibility points, not claims that Copilot currently exposes those signals natively.

The `onEvent` lifecycle sink emits `started` after the Advisor session is created, followed by one terminal event (`completed`, `failed`, or `aborted`). A failure/cancellation before session creation emits only the terminal event. Events share a stable `traceId` (generated once if omitted), optional `turnId`, Copilot tool-call ID, Worker session ID and optional Worker agent ID, actual `workerModel`, configured Advisor `model`, consultation ID, start/finish timestamps, duration, and Advisor session ID when created. `failed` carries the `advice_unavailable` outcome and reason; explicit cancellation/SDK aborts use `aborted` and the unavailable reason `aborted`. The `onTraceEvent` sink emits matching `advisor.started`, `advisor.completed`, `advisor.unavailable`, or `advisor.aborted` trace events with the same trace ID. Its top-level `sessionId`/`agentId` identify the Worker for normal trace filtering; `data.advisorSessionId` identifies the isolated Advisor session, avoiding accidental mixing of the two session identities.

A completed result contains:
- recommendation: `accept`, `reject`, `revise`, or `insufficient_information`
- executive summary
- severity-ranked findings with evidence, impact and recommendation
- alternatives, assumptions and unresolved questions
- confidence from 0 to 1

Confidence is the Advisor's self-assessment, not a calibrated probability. The result also includes `usage`: per-call model usage plus aggregate input/output/reasoning/cache token counts when reported.

### Model and reasoning

The service requires an explicit `advisorModel`; `auto` is rejected. `modelPairs` is a host-approved exact Worker/Advisor model-pair allowlist. The actual Worker model is supplied on each consultation and must match an approved pair. `start()` verifies that the configured Advisor model is present in the Copilot SDK model catalogue. Profiles may tune reasoning effort but cannot override the configured Advisor model. Model-name comparison does not infer relative capability; the host owns the allowlist.

### Lifecycle and limitations

Call `close()` when the owning application shuts down. Each consultation disconnects and deletes its ephemeral session after completion. Event callbacks are best-effort and cannot fail the consultation.

Specialist-agent delegation remains the Worker/coordinator's responsibility; Advisor-Service is deliberately not a specialist roster manager and the Advisor receives no tools. The Advisor model is fixed per service instance. If a host needs separate advisor tiers, configure separate service instances and bind each to an explicit allowlisted Worker/Advisor model policy rather than letting the Worker choose an arbitrary model.

Each consultation uses an ephemeral Advisor session that is disconnected and deleted after the result/usage snapshot is collected. The service does not retain a parallel transcript store. Hosts that need durable review or audit history should persist the structured result and correlated trace events under their own retention, access-control and audit policy.

The service subscribes to Copilot SDK `assistant.usage` events for per-call token and multiplier details. Before deleting the isolated Advisor session, it also attempts the SDK's experimental `session.rpc.usage.getMetrics()` snapshot. When available, the session snapshot takes precedence for aggregate `totalNanoAiu` and `totalPremiumRequestCost`; individual calls remain sourced from the live events. If the RPC is absent or fails, the service falls back to the per-call event subtotal.

The usage summary carries `aiCreditsStatus` (`complete`, `partial`, or `unavailable`) so a numeric subtotal is not mistaken for complete accounting. It exposes `aiCreditUsdEquivalent` only when the session reports complete accounting, using the published Copilot AI-credit rate (1 AI Credit = $0.01 USD and the SDK's nano-AIU scaling). This is an AI-credit USD equivalent, **not an invoice amount**; bundled credits, plan allowances and actual payment treatment remain account/billing concerns. See [Copilot SDK usage and billing](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing) and [GitHub Copilot billing](https://docs.github.com/en/billing/concepts/product-billing/github-copilot-billing). If completeness is missing or partial, the USD-equivalent field is omitted. When a Run-level Nano-AIU budget is configured, a session-RPC subtotal without an explicit `complete` status fails closed: the partial value remains visible in the result, but the remaining Run budget is treated as consumed so another consultation is not admitted on incomplete accounting. The session metrics RPC is experimental, so pin and test the Copilot SDK/runtime when relying on it.

Each call retains its `premiumRequestMultiplier`; the aggregate is named `totalPremiumRequestCost`, matching SDK terminology. Missing metrics remain undefined. The optional `onTraceEvent` sink emits provider-neutral events compatible with `AgentTraceRecorder.record()`, including the cost source and accounting completeness. Supply the same `traceId` used by the Worker so `@saga/agent-tracing` can query and aggregate Worker + Advisor events in one Run; use `aggregateAgentTokenUsage` for the combined token view. Advisor-Service deliberately has no direct dependency on `@saga/agent-tracing`.

```ts
import { aggregateAgentTokenUsage } from "@saga/agent-tracing";

const runEvents = await traceRecorder.query({ traceId: currentTraceId });
const advisorEvents = runEvents.filter((event) => event.category === "advisor");
const workerEvents = runEvents.filter((event) => event.agentId === workerAgentId);
const advisorRunEvents = [...workerEvents, ...advisorEvents];
const combinedUsage = aggregateAgentTokenUsage(advisorRunEvents.flatMap((event) => event.usage ? [event.usage] : []));
```

The caller can present `workerEvents`, `advisorEvents` and `combinedUsage` as separate subtotals and a Run total.

This package is a consultation capability, not an A2A server, durable job queue, policy engine, approval service or audit system. The optional HTTP adapter is a thin transport wrapper; hosts retain identity, authorization, TLS, rate-limit and audit responsibilities.

## Migration from the previous API

The model fallback and optional model selection have been intentionally removed. Configure `advisorModel` and `modelPairs` at service construction, call `await advisor.start()` before accepting requests, and supply the actual `workerModel` on every in-process consultation (or through `getWorkerModel` in the Copilot Tool adapter). Replace `defaultModel` with `advisorModel`; `auto` is no longer accepted. The result is now a discriminated union, so callers should branch on `result.status` before reading `response`. The Tool adapter's `question` is optional; for `full_conversation`, configure `getConversation` and ensure the host authorizes/redacts the transcript.

## Verification

```sh
npm run --workspace=@saga/advisor-service build
npm run --workspace=@saga/advisor-service typecheck
npm run --workspace=@saga/advisor-service test
```
