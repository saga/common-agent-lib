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
  createConsultAdvisorTool,
} from "@saga/advisor-service";

const advisor = new AdvisorService({
  defaultModel: "auto",
  defaultReasoningEffort: "high",
  maxConsultationsPerRun: 4,
  onEvent: (event) => auditSink.write(event),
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
  tools: { definitions: [consultAdvisor] },
});

// The Worker can now call consult_advisor during its own turn.
```

The example's `auditSink`, `loadWorkerConversationExcerpt`, `loadAuthorizedEvidence`, `currentRunId`, and `copilotClient` belong to the host application.

## HTTP service

The package can run as a traditional HTTP service without Express or Fastify. It uses Node's built-in HTTP server and requires the host to provide an authorization callback; requests are rejected when the callback returns false.

```ts
import { createAdvisorHttpServer } from "@saga/advisor-service";

const server = createAdvisorHttpServer(advisor, {
  authorize: async (request) => verifyWorkerServiceIdentity(request),
  maxBodyBytes: 1_000_000,
});

server.listen(4318, "127.0.0.1");
```

- `GET /health`: minimal liveness response.
- `POST /v1/consult`: authorized structured consultation.
- Client disconnects abort the corresponding Advisor session.
- The host owns network binding, TLS termination, identity verification, rate limiting and durable quotas.

## API

### AdvisorService

- `consult(request)`: starts a separate, tool-less Copilot session and returns a validated recommendation.
- `resetBudget(budgetKey)`: resets the in-memory consultation counter for a Run.
- `close()`: aborts active consultations and stops the internally owned Copilot client.

Options include default model, reasoning effort, timeout, maximum context characters, maximum consultations per Run, custom profiles, and a best-effort event sink.

A budget key is optional. When supplied, its consultation count is enforced in memory by this service instance. It is not a durable cross-process quota. Persisted budgets belong to the host.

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

Confidence is the Advisor's self-assessment, not a calibrated probability.

### Model and reasoning

The Advisor profile can override the default model and reasoning effort. Otherwise the service uses `defaultModel` (or Copilot's `auto` routing) and `defaultReasoningEffort`. Confirm model availability with the Copilot SDK runtime before production use.

### Lifecycle and limitations

Call `close()` when the owning application shuts down. Each consultation disconnects and deletes its ephemeral session after completion. Event callbacks are best-effort and cannot fail the consultation.

The SDK's model usage metrics are not yet normalized into this package's result contract. The event sink records consultation lifecycle, model, duration and failures; token/cost accounting should be added only against the SDK's provider-reported usage fields, without estimating from text length.

This package is a consultation capability, not an HTTP server, A2A server, durable job queue, policy engine, approval service or audit system. Hosts may expose it over HTTP or A2A separately when deployment boundaries require that.

## Verification

```sh
npm run --workspace=@saga/advisor-service build
npm run --workspace=@saga/advisor-service typecheck
npm run --workspace=@saga/advisor-service test
```
