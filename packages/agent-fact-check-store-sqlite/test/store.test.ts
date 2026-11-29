import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteFactCheckStore } from '../src/index.js';

function temporaryStore() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'fact-check-store-'));
  const store = new SqliteFactCheckStore({
    filename: path.join(root, 'ledger.sqlite'),
    artifactDirectory: path.join(root, 'artifacts'),
  });
  return { root, store };
}

function partialLedger() {
  return {
    schemaVersion: 1 as const,
    auditId: 'audit-1',
    document: {
      document: { documentId: 'doc-1', title: 'Example' },
      contentHash: 'sha256:document',
      capturedAt: '2026-11-29T10:00:00Z',
    },
    blocks: [],
    claims: [],
    claimRecords: [],
    searches: [],
    sources: [],
    passages: [],
    evidenceLinks: [],
    citations: [],
    numericChecks: [],
    assessments: [],
    status: 'partial' as const,
    createdAt: '2026-11-29T10:00:00Z',
  };
}

test('stores content-addressed artifacts and verifies bytes on read', () => {
  const { root, store } = temporaryStore();
  try {
    const bytes = new TextEncoder().encode('immutable source snapshot');
    const ref = store.putArtifact({
      auditId: 'audit-1', id: 'original', role: 'original_document',
      bytes, mediaType: 'text/plain',
    });
    assert.equal(ref.contentHash.startsWith('sha256:'), true);
    assert.deepEqual(store.readArtifact('original'), bytes);
    assert.equal(store.getArtifactReference('original')?.contentHash, ref.contentHash);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('artifact IDs cannot be reused with different content', () => {
  const { root, store } = temporaryStore();
  try {
    store.putArtifact({
      auditId: 'audit-1', id: 'original', role: 'original_document',
      bytes: new TextEncoder().encode('version one'),
    });
    assert.throws(() => store.putArtifact({
      auditId: 'audit-1', id: 'original', role: 'original_document',
      bytes: new TextEncoder().encode('version two'),
    }), /immutable/);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('stores append-only ledger revisions and reloads prior versions', () => {
  const { root, store } = temporaryStore();
  try {
    const first = partialLedger();
    const revision1 = store.saveAudit(first);
    const second = { ...first, status: 'partial' as const, createdAt: '2026-11-29T11:00:00Z' };
    const revision2 = store.saveAudit(second);
    assert.equal(revision1.revision, 1);
    assert.equal(revision2.revision, 2);
    assert.equal(store.loadAudit('audit-1', 1)?.createdAt, first.createdAt);
    assert.equal(store.loadAudit('audit-1')?.createdAt, second.createdAt);
    assert.equal(store.listAuditRevisions('audit-1').length, 2);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('refuses to persist an invalid ledger', () => {
  const { root, store } = temporaryStore();
  try {
    const ledger = partialLedger();
    ledger.document.contentHash = '';
    assert.throws(() => store.saveAudit(ledger), /validation failed/);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
