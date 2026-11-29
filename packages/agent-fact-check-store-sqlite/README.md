# @saga/agent-fact-check-store-sqlite

Local durable storage adapter for `@saga/agent-fact-check`.

- SQLite stores audit metadata, append-only ledger revisions and artifact metadata.
- The filesystem stores immutable, SHA-256 content-addressed artifact bytes.
- `saveAudit` runs the domain validator and verifies every referenced artifact exists with the same hash before committing.
- JSON remains the export/interchange format; this adapter does not change the domain package or require a graph database.

Node.js >=22.13 is required for the built-in `node:sqlite` module.

~~~ts
const store = new SqliteFactCheckStore({ filename: './data/fact-check.sqlite', artifactDirectory: './data/artifacts' });
const original = await store.putArtifact({
  auditId: 'audit-1', id: 'original-pdf', role: 'original_document',
  bytes: new Uint8Array(await readFile('./report.pdf')), mediaType: 'application/pdf',
});
ledger.document.artifactId = original.id;
ledger.artifacts = [...(ledger.artifacts ?? []), original];
await store.saveAudit(ledger);
const loaded = store.loadAudit('audit-1');
store.close();
~~~

Artifact IDs are immutable: writing the same ID with different bytes or metadata fails. Ledger revisions are append-only; an existing audit ID receives the next revision. Concurrent writers are serialized by SQLite transactions and the configured busy timeout. Use a different repository adapter for multi-host deployments; do not share a local SQLite file over a network filesystem.
