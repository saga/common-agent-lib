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
  defaultModel: "auto",
  defaultReasoningEffort: "high",
  maxConsultationsPerRun: 4,
  budgetStore: new SqliteAdvisorBudgetStore("./data/advisor-budgets.sqlite"),
  onEvent: (event) => telemetrySink.write(event),
});

const consultAdvisor = createConsultAdvisorTool(advisor, {
  getContext: async () => ({
    objective: "Choose a safe agent integration architecture",
    currentTask: "Compare a custom tool call with A2A delegation",
    conversationContext: await loadWorkerConversationExcerpt(),
    evidence: await loadAuthorizedEvidence(),
    constraints: ["The Worker retains execution control"],
  }),
  getBudgetKey: () => currentRunId,
});

const workerSession = await copilotClient.createSession({
  model: "gpt-5.4",
  systemMessage: { mode: "append", content: ADVISOR_CONSULTATION_POLICY },
  tools: { definitions: [consultAdvisor] },
});

// The Worker can now call consult_advisor during its own turn.
```

The example's `telemetrySink`, `loadWorkerConversationExcerpt`, `loadAuthorizedEvidence`, `currentRunId`, and `copilotClient` belong to the host application.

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

- `consult(request)`: starts a separate, tool-less Copilot session and returns a validated recommendation.
- `resetBudget(budgetKey)`: resets a Run quota in the configured store.
- `getBudgetUsage(budgetKey)`: reads the number of reserved consultation attempts.
- `InMemoryAdvisorBudgetStore`: process-local default for development and single-process use.
- `SqliteAdvisorBudgetStore`: durable quota counter shared by service processes on the same host and local filesystem. Call its `close()` when the owning host shuts down. Implement `AdvisorBudgetStore` with a distributed database or quota service when instances run on separate hosts.
- `close()`: aborts active consultations and stops the internally owned Copilot client.

Options include default model, reasoning effort, timeout, maximum context characters, maximum consultations per Run, a pluggable budget store, custom profiles, and a best-effort event sink.

A budget key is optional at the in-process API boundary. When supplied, the configured store atomically reserves one attempt before the model call. Failed and timed-out calls still consume a reservation, preventing retries from bypassing the limit. The default in-memory store is process-local; use `SqliteAdvisorBudgetStore` for durable cross-process limits on a shared filesystem, or implement `AdvisorBudgetStore` for a distributed store. Reset a key only when the host has deliberately ended or restarted that Run. Budget keys must be stable and host-owned.

### Context ownership

The host must retrieve and authorize context before calling the service. Context is rendered deterministically and is never silently truncated. If it exceeds `maxContextChars`, the call fails with an explicit error so the host can select or summarize context under its own evidence and authorization rules.

### Profiles

Built-in profiles: `architect`, `security`, `domain`, `engineering`, and `critical-reviewer`. Applications can add profiles with their own system prompt, model and reasoning effort.

### Structured response

The result contains:
- recommendation: `accept`, `reject`, `revise`, or `insufficient_information`
- executive summary
- severity-ranked findings with evidence, impact and recommendation
- alternatives, assumptions and unresolved questions
- confidence from 0 to 1

Confidence is the Advisor's self-assessment, not a calibrated probability. The result also includes `usage`: per-call model usage plus aggregate input/output/reasoning/cache token counts when reported.

### Model and reasoning

The Advisor profile can override the default model and reasoning effort. Otherwise the service uses `defaultModel` (or Copilot's `auto` routing) and `defaultReasoningEffort`. Confirm model availability with the Copilot SDK runtime before production use.

### Lifecycle and limitations

Call `close()` when the owning application shuts down. Each consultation disconnects and deletes its ephemeral session after completion. Event callbacks are best-effort and cannot fail the consultation.

The service subscribes to Copilot SDK `assistant.usage` events and includes per-call usage in the result and completed/failed lifecycle events. It aggregates input, output, reasoning, cache-read and cache-write tokens. Cache counts are subsets of input tokens and are not added again. Where the SDK reports `copilotUsage.totalNanoAiu`, the package preserves and aggregates that provider-reported charge in `totalNanoAiu`. It is an AI-credit accounting unit, not USD; the package does not convert it to currency. Copilot SDK `cost` is a premium-request multiplier, not a monetary amount; it is exposed separately as `premiumRequestMultiplier`. Missing provider metrics remain undefined rather than being reported as zero.

This package is a consultation capability, not an A2A server, durable job queue, policy engine, approval service or audit system. The optional HTTP adapter is a thin transport wrapper; hosts retain identity, authorization, TLS, rate-limit and audit responsibilities.

## Verification

```sh
npm run --workspace=@saga/advisor-service build
npm run --workspace=@saga/advisor-service typecheck
npm run --workspace=@saga/advisor-service test
```
