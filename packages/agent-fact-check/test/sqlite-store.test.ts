import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteFactCheckStore } from '../src/storage/sqlite.js';
import { compareCrossDocumentAssertions, type ConsistencyReviewRun } from '../src/consistency.js';

function temporaryStore() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'fact-check-store-'));
  const store = new SqliteFactCheckStore({
    filename: path.join(root, 'ledger.sqlite'),
    artifactDirectory: path.join(root, 'artifacts'),
  });
  return { root, store };
}

function partialLedger(documentId = 'doc-1') {
  const sourceText = documentId === 'doc-1' ? 'Acme acquired Beta.' : 'Acme did not acquire Beta.';
  return {
    schemaVersion: 1 as const,
    auditId: 'audit-1',
    document: {
      document: { documentId, title: 'Example' },
      contentHash: 'sha256:document',
      capturedAt: '2026-11-29T10:00:00Z',
    },
    blocks: [{
      id: 'block-1', kind: 'paragraph' as const, locator: 'page 1 paragraph 1',
      disposition: 'claim' as const, claimIds: ['claim-1'],
    }],
    claims: [{
      id: 'claim-1',
      document: { documentId, title: 'Example' },
      text: sourceText,
      kind: 'historical_fact' as const,
      priority: 'normal' as const,
      checkability: 'high' as const,
      location: { quote: sourceText },
      entities: ['Acme', 'Beta'],
      citationMarkers: [],
    }],
    claimRecords: [{
      claimId: 'claim-1', blockIds: ['block-1'], status: 'in_progress' as const,
      counterEvidenceSearchRequired: false,
    }],
    searches: [],
    sources: [],
    passages: [],
    evidenceLinks: [],
    citations: [],
    numericChecks: [],
    relationAssertions: [{
      id: documentId === 'doc-1' ? 'r1' : 'r2',
      subject: 'Acme', predicate: 'acquired', object: 'Beta',
      sourceDocumentId: documentId, chunkId: 'block-1',
      claimIds: ['claim-1'], sourceQuote: sourceText,
    }],
    relationAuditRecords: [{
      relationAssertionId: documentId === 'doc-1' ? 'r1' : 'r2',
      status: 'in_progress' as const,
    }],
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

test('persists consistency review snapshots against exact source audit revisions', () => {
  const { root, store } = temporaryStore();
  try {
    const first = { ...partialLedger(), auditId: 'audit-1' };
    const second = { ...partialLedger('doc-2'), auditId: 'audit-2' };
    const firstRevision = store.saveAudit(first);
    const secondRevision = store.saveAudit(second);
    const assertions = [
      { id: 'r1', targetKind: 'relation_assertion' as const, targetId: 'r1', subject: 'Acme', predicate: 'acquired', object: 'Beta', sourceAuditId: 'audit-1', sourceDocumentId: 'doc-1', sourceQuote: 'Acme acquired Beta.', polarity: 'affirmed' as const },
      { id: 'r2', targetKind: 'relation_assertion' as const, targetId: 'r2', subject: 'Acme', predicate: 'acquired', object: 'Beta', sourceAuditId: 'audit-2', sourceDocumentId: 'doc-2', sourceQuote: 'Acme did not acquire Beta.', polarity: 'negated' as const },
    ];
    const findings = compareCrossDocumentAssertions(assertions);
    const run: ConsistencyReviewRun = {
      schemaVersion: 1, reviewId: 'review-1',
      sourceAuditRevisions: [
        { auditId: 'audit-1', revision: firstRevision.revision, ledgerHash: firstRevision.ledgerHash },
        { auditId: 'audit-2', revision: secondRevision.revision, ledgerHash: secondRevision.ledgerHash },
      ],
      assertions, findings, resolutions: [], status: 'open',
      createdAt: '2026-11-29T10:00:00Z', updatedAt: '2026-11-29T10:00:00Z',
    };
    const saved = store.saveConsistencyReview(run);
    assert.equal(saved.revision, 1);
    assert.equal(store.loadConsistencyReview('review-1')?.findings[0].kind, 'polarity_conflict');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('rejects consistency review if a referenced source audit revision is absent', () => {
  const { root, store } = temporaryStore();
  try {
    const run: ConsistencyReviewRun = {
      schemaVersion: 1, reviewId: 'review-missing',
      sourceAuditRevisions: [{ auditId: 'missing-audit', revision: 1, ledgerHash: 'sha256:missing' }],
      assertions: [], findings: [], resolutions: [], status: 'open',
      createdAt: '2026-11-29T10:00:00Z', updatedAt: '2026-11-29T10:00:00Z',
    };
    assert.throws(() => store.saveConsistencyReview(run), /missing or changed source audit revision/);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
