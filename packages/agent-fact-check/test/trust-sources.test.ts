import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalTrustSourceLibrary } from '../src/index.js';

function temporaryLibrary() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'fact-check-trust-sources-'));
  return { root, library: new LocalTrustSourceLibrary({ directory: path.join(root, 'trust-sources') }) };
}

test('stores approved source content locally with original provenance and a review snapshot', () => {
  const { root, library } = temporaryLibrary();
  try {
    const bytes = new TextEncoder().encode('# Regulation\nThe actual source text.');
    const metadata = library.add({
      id: 'official-regulation-2026',
      title: 'Official regulation',
      bytes,
      originalFileName: 'regulation.md',
      mediaType: 'text/markdown',
      originalUrl: 'https://example.gov/regulation',
      author: 'Regulator',
      publisher: 'Example Government',
      originalPublishedAt: '2026-01-02T03:04:05Z',
      sourceKind: 'regulatory',
      isPrimarySource: true,
      tags: ['law', 'official'],
      scope: ['United States'],
      trustLevel: 'unquestionable',
      reviewerKind: 'human',
      reviewedBy: 'human-reviewer',
      reviewedAt: '2026-02-01T12:00:00Z',
      reviewRationale: 'Read the original text and checked its publisher and scope.',
    });

    assert.equal(metadata.reviewHistory[0].status, 'approved');
    assert.equal(metadata.reviewHistory[0].trustLevel, 'unquestionable');
    assert.deepEqual(library.readContent(metadata.id), bytes);
    assert.equal(library.list().length, 1);

    const snapshot = library.snapshot(metadata.id);
    assert.equal(snapshot.originalUrl, 'https://example.gov/regulation');
    assert.equal(snapshot.author, 'Regulator');
    assert.equal(snapshot.originalPublishedAt, '2026-01-02T03:04:05.000Z');
    assert.match(snapshot.contentHash, /^sha256:/);
    assert.match(snapshot.metadataHash, /^sha256:/);

    const source = library.toEvidenceSource(metadata.id);
    assert.equal(source.trustSourceRef?.id, metadata.id);
    assert.equal(source.trustSourceRef?.reviewRevision, 1);
    assert.equal(source.contentHash, snapshot.contentHash);
    assert.equal(source.sourceKind, 'regulatory');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('review changes are append-only and revocation removes a source from the trusted listing', () => {
  const { root, library } = temporaryLibrary();
  try {
    const metadata = library.add({
      id: 'source-to-revoke',
      title: 'Reviewable source',
      bytes: new TextEncoder().encode('Source body'),
      originalFileName: 'source.txt',
      mediaType: 'text/plain',
      trustLevel: 'very_high',
      reviewerKind: 'human',
      reviewedBy: 'reviewer-one',
      reviewRationale: 'Initial review.',
    });

    const revoked = library.review(metadata.id, {
      status: 'revoked',
      reviewerKind: 'human',
      reviewedBy: 'reviewer-two',
      rationale: 'A later correction invalidated the source.',
    });
    assert.equal(revoked.reviewHistory.length, 2);
    assert.equal(revoked.reviewHistory[1].revision, 2);
    assert.equal(library.list().length, 0);
    assert.equal(library.list({ includeRevoked: true }).length, 1);
    assert.throws(() => library.readContent(metadata.id), /revoked/);
    assert.throws(() => library.snapshot(metadata.id), /Only approved/);

    const reinstated = library.review(metadata.id, {
      status: 'approved',
      trustLevel: 'reference',
      reviewerKind: 'human',
      reviewedBy: 'reviewer-three',
      rationale: 'Reinstated only for contextual reference.',
    });
    assert.equal(reinstated.reviewHistory.length, 3);
    assert.equal(library.snapshot(metadata.id).trustLevel, 'reference');
    assert.deepEqual(library.readContent(metadata.id), new TextEncoder().encode('Source body'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('detects modified content instead of continuing to trust it', () => {
  const { root, library } = temporaryLibrary();
  try {
    const metadata = library.add({
      id: 'immutable-content',
      title: 'Immutable content',
      bytes: new TextEncoder().encode('original'),
      originalFileName: 'original.txt',
      mediaType: 'text/plain',
      trustLevel: 'very_high',
      reviewerKind: 'human',
      reviewedBy: 'reviewer',
      reviewRationale: 'Reviewed.',
    });
    writeFileSync(path.join(root, 'trust-sources', 'sources', metadata.id, 'content'), 'tampered');
    assert.throws(() => library.readContent(metadata.id), /integrity check failed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('rejects unsafe source IDs and invalid original links', () => {
  const { root, library } = temporaryLibrary();
  try {
    const common = {
      title: 'Invalid source',
      bytes: new TextEncoder().encode('content'),
      originalFileName: 'source.txt',
      mediaType: 'text/plain',
      trustLevel: 'very_high' as const,
      reviewerKind: 'human',
      reviewedBy: 'reviewer',
      reviewRationale: 'Reviewed.',
    };
    assert.throws(() => library.add({ ...common, id: '../outside' }), /safe directory name/);
    assert.throws(() => library.add({ ...common, id: 'bad-url', originalUrl: 'file:///etc/passwd' }), /HTTP or HTTPS/);
    assert.throws(() => library.add({ ...common, id: 'bad-path', originalFileName: '..\\outside.txt' }), /filename, not a path/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
