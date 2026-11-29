# @saga/agent-fact-check-worker-copilot

Copilot SDK adapter that executes each Fact Check work item in a fresh, separate Copilot session.

The host must provide:
- immutable input loading;
- prompt construction from only the supplied work item and resolved inputs;
- session configuration and permission policy;
- durable output persistence;
- scheduling/retry policy and Audit Ledger persistence.

The adapter hashes every loaded input and rejects a mismatch before calling the model. It creates a new session per work item, records model/prompt/runtime identity, and deletes the session after the turn. It does not share conversation history or sibling results.

No tools are added by this package. The host should expose no tools for pure verification work; if tools are required, the host must explicitly allowlist them in the session config and retain the permission policy.

The output persistence callback must return a durable immutable reference. The adapter does not treat an in-memory model response as an audited output artifact.
