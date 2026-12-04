# Advisor-Service Review Action Plan

基于对六项外部审核建议的复核，按以下顺序实施。所有完成项必须有测试或明确记录的外部限制；每个阶段更新本文件。

## P0 — Correctness and trust boundaries

- [ ] **P0.1 Explicit Advisor model and model-pair policy**
  - Require explicit `advisorModel`; reject empty values and `auto`.
  - Require a host-configured worker/advisor pair allowlist; reject unapproved pairs before creating a session.
  - Validate the Advisor model against the Copilot SDK model catalogue when the service starts.
  - Ensure profile overrides cannot bypass the configured Advisor model/pair policy.
- [ ] **P0.2 Full conversation context**
  - Add `curated` and `full_conversation` modes.
  - Make `question` optional; preserve it as an additional review focus.
  - Accept host-supplied original conversation messages, enforce size limits, and treat all messages as untrusted data.
  - Keep authorization, filtering and secret redaction at the host boundary.
- [ ] **P0.3 Correct profile, usage and lifecycle behavior**
  - Add typed profile errors and map unknown profiles to HTTP 400.
  - Preserve per-call premium-request multipliers; expose the SDK-compatible aggregate field without mislabelling it.
  - Ensure `close()` aborts, disconnects and deletes every active ephemeral session before stopping the owned client.
- [ ] **P0.4 SQLite concurrency**
  - Enable WAL and configurable `busy_timeout` for budget storage.
  - Add a real child-process contention test against one shared database file.

## P1 — Resilience, accounting and observability

- [ ] **P1.1 Explicit consultation outcomes**
  - Return `completed`, `advice_unavailable`, or `budget_exhausted` for expected consultation outcomes.
  - Distinguish provider-redacted content, refusal, invalid/unstructured response and upstream unavailability.
  - Preserve consultation metadata and all usage collected before the unavailable outcome.
  - Do not turn programming errors or authorization failures into successful-looking advice results.
- [ ] **P1.2 Cost budget**
  - Keep consultation-count limits separate from provider-cost limits.
  - Add provider/unit-aware budgets (initially Copilot Nano-AIU); never label AI credits as USD.
  - Reject subsequent consultations with a typed budget-exhausted outcome.
  - Document that post-call usage is not a strict pre-call hard cap; use conservative reservations only where a defensible estimate exists.
- [ ] **P1.3 Run-level usage integration**
  - Emit trace-correlated Advisor usage events through a provider-neutral sink compatible with `@saga/agent-tracing`.
  - Preserve per-call model, token, premium-request multiplier and Nano-AIU data.
  - Provide a Run-level query/aggregation example using the shared `traceId`; keep Worker and Advisor subtotals distinct.
  - Avoid adding a second usage database or coupling this package to another `@saga/*` package.
- [ ] **P1.4 HTTP and tool contract**
  - Map expected errors/outcomes to stable HTTP status and response bodies.
  - Ensure Tool adapters return machine-readable outcomes instead of opaque thrown errors for budget exhaustion and unavailable advice.

## P2 — Documentation and verification

- [ ] Update API examples, migration notes and deployment boundaries.
- [ ] Run Advisor build, typecheck and tests, plus relevant agent-tracing tests.
- [ ] Run dedicated GitHub Actions CI and inspect job logs.
- [ ] Confirm all changes are committed directly to `main`; record any remaining limitations here.

## Design constraints

- Advisor remains an independent, tool-less consultation capability; it does not execute Worker actions.
- Full conversation is host-provided and host-authorized, never scraped from another runtime session by Advisor-Service.
- Model capability superiority is not inferred from model-name strings; the host allowlist is the authority.
- Provider cost units are never mixed or converted without a provider-defined conversion.
- Expected Advisor unavailability must not force a Worker turn to fail, but policy/security failures must remain explicit.
