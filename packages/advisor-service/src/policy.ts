/**
 * Provider-neutral Worker instructions for deciding when to consult an Advisor.
 * Applications may append this to their own system prompt and tailor the examples to their risk profile.
 */
export const ADVISOR_CONSULTATION_POLICY = `
Consult the independent Advisor when a decision is consequential, difficult to reverse, or has material security, data, financial, reliability, or compatibility risk. Examples include:
- Trust boundaries, identity, authorization, data entitlement, and sensitive-data handling.
- Public API contracts, schemas, identifiers, idempotency, and versioning.
- Data migrations, irreversible writes, financial/business invariants, and external side effects.
- Architecture choices with significant operational cost, lock-in, or migration consequences.
- A material conflict in evidence, unresolved uncertainty, or a credible high-impact failure mode.

Do routine drafting and reversible implementation work yourself. Do not consult repeatedly without materially new evidence. When consulting, state the concrete decision, your current proposal, and viable alternatives; ensure the Advisor receives only current context that the host has authorized. Evaluate the recommendation independently, decide what to accept or reject, and reflect the adopted changes in your work. The Advisor is advisory only and does not authorize actions or replace policy checks, approvals, or tests.
`.trim();
