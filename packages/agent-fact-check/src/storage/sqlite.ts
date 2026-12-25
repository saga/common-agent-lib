import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type { AuditArtifactReference, AuditLedger } from '../audit.js';
import type { ConsistencyReviewRun } from '../consistency.js';
import { validateAuditLedger } from '../audit.js';
import { validateConsistencyReview } from '../consistency.js';

export interface SqliteFactCheckStoreOptions {
  filename: string;
  artifactDirectory: string;
  busyTimeoutMs?: number;
}
export interface PutFactCheckArtifactInput {
  auditId: string;
  id: string;
  role: AuditArtifactReference['role'];
  bytes: Uint8Array;
  capturedAt?: string;
  mediaType?: string;
  versionId?: string;
}
export interface StoredAuditRevision {
  auditId: string;
  revision: number;
  ledgerHash: string;
  createdAt: string;
}

const sha256 = (value: Uint8Array | string): string =>
  'sha256:' + createHash('sha256').update(value).digest('hex');

export class SqliteFactCheckStore {
  readonly db: DatabaseSync;
  readonly artifactDirectory: string;
  private closed = false;

  constructor(options: SqliteFactCheckStoreOptions) {
    if (!options.filename?.trim()) throw new TypeError('filename is required');
    if (!options.artifactDirectory?.trim()) throw new TypeError('artifactDirectory is required');
    const timeout = options.busyTimeoutMs ?? 5_000;
    if (!Number.isSafeInteger(timeout) || timeout < 0 || timeout > 30_000) {
      throw new TypeError('busyTimeoutMs must be an integer between 0 and 30000');
    }
    const filename = options.filename === ':memory:' ? ':memory:' : path.resolve(options.filename);
    this.artifactDirectory = path.resolve(options.artifactDirectory);
    if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    mkdirSync(this.artifactDirectory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename, { timeout });
    if (filename !== ':memory:') chmodSync(filename, 0o600);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS audits (audit_id TEXT PRIMARY KEY, latest_revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS audit_revisions (audit_id TEXT NOT NULL, revision INTEGER NOT NULL, ledger_json TEXT NOT NULL, ledger_hash TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(audit_id, revision), FOREIGN KEY(audit_id) REFERENCES audits(audit_id));' +
      'CREATE INDEX IF NOT EXISTS audit_revisions_created ON audit_revisions(audit_id, created_at DESC);' +
      'CREATE TABLE IF NOT EXISTS artifacts (artifact_id TEXT PRIMARY KEY, audit_id TEXT NOT NULL, role TEXT NOT NULL, content_hash TEXT NOT NULL, uri TEXT NOT NULL, captured_at TEXT NOT NULL, media_type TEXT, version_id TEXT, relative_path TEXT NOT NULL, FOREIGN KEY(audit_id) REFERENCES audits(audit_id));' +
      'CREATE INDEX IF NOT EXISTS artifacts_audit ON artifacts(audit_id, role);' +
      'CREATE TABLE IF NOT EXISTS consistency_reviews (review_id TEXT PRIMARY KEY, latest_revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS consistency_review_revisions (review_id TEXT NOT NULL, revision INTEGER NOT NULL, review_json TEXT NOT NULL, review_hash TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(review_id, revision), FOREIGN KEY(review_id) REFERENCES consistency_reviews(review_id));'
    );
  }

  private assertOpen(): void {
    if (this.closed) throw new Error('Fact Check store is closed.');
  }

  putArtifact(input: PutFactCheckArtifactInput): AuditArtifactReference {
    this.assertOpen();
    if (!input.auditId.trim() || !input.id.trim()) throw new TypeError('auditId and artifact id are required');
    const bytes = Buffer.from(input.bytes);
    const contentHash = sha256(bytes);
    const relativePath = path.join('sha256', contentHash.slice(7, 9), contentHash.slice(7));
    const destination = path.join(this.artifactDirectory, relativePath);
    mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    if (existsSync(destination)) {
      if (sha256(readFileSync(destination)) !== contentHash) throw new Error('Content-addressed artifact integrity check failed.');
    } else {
      const temporary = destination + '.' + process.pid + '.' + createHash('sha1').update(input.id).digest('hex').slice(0, 8) + '.tmp';
      try {
        writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
        renameSync(temporary, destination);
      } catch (error) {
        rmSync(temporary, { force: true });
        if (!existsSync(destination)) throw error;
        if (sha256(readFileSync(destination)) !== contentHash) throw new Error('Artifact write race produced different content.');
      }
    }
    const capturedAt = input.capturedAt ?? new Date().toISOString();
    this.db.prepare('INSERT OR IGNORE INTO audits(audit_id,latest_revision,created_at,updated_at) VALUES(?,0,?,?)').run(input.auditId, capturedAt, capturedAt);
    const uri = pathToFileURL(destination).href;
    const existing = this.db.prepare('SELECT * FROM artifacts WHERE artifact_id = ?').get(input.id) as Record<string, unknown> | undefined;
    if (existing) {
      if (existing.audit_id !== input.auditId || existing.content_hash !== contentHash || existing.role !== input.role
        || (existing.media_type ?? null) !== (input.mediaType ?? null)
        || (existing.version_id ?? null) !== (input.versionId ?? null)) {
        throw new Error('Artifact IDs are immutable and cannot be reused with different audit, role or content.');
      }
      return this.mapArtifact(existing);
    }
    this.db.prepare(
      'INSERT INTO artifacts(artifact_id,audit_id,role,content_hash,uri,captured_at,media_type,version_id,relative_path) VALUES(?,?,?,?,?,?,?,?,?)'
    ).run(input.id, input.auditId, input.role, contentHash, uri, capturedAt, input.mediaType ?? null, input.versionId ?? null, relativePath);
    return {
      id: input.id, role: input.role, uri, contentHash, capturedAt,
      ...(input.mediaType ? { mediaType: input.mediaType } : {}),
      storageProvider: 'local-filesystem',
      ...(input.versionId ? { versionId: input.versionId } : {}),
    };
  }

  readArtifact(id: string): Uint8Array {
    this.assertOpen();
    const row = this.db.prepare('SELECT relative_path, content_hash FROM artifacts WHERE artifact_id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) throw new Error('Unknown artifact: ' + id);
    const bytes = readFileSync(path.join(this.artifactDirectory, String(row.relative_path)));
    if (sha256(bytes) !== row.content_hash) throw new Error('Stored artifact hash mismatch: ' + id);
    return new Uint8Array(bytes);
  }

  getArtifactReference(id: string): AuditArtifactReference | undefined {
    this.assertOpen();
    const row = this.db.prepare('SELECT * FROM artifacts WHERE artifact_id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapArtifact(row) : undefined;
  }

  private mapArtifact(row: Record<string, unknown>): AuditArtifactReference {
    return {
      id: String(row.artifact_id),
      role: String(row.role) as AuditArtifactReference['role'],
      uri: String(row.uri),
      contentHash: String(row.content_hash),
      capturedAt: String(row.captured_at),
      ...(row.media_type ? { mediaType: String(row.media_type) } : {}),
      storageProvider: 'local-filesystem',
      ...(row.version_id ? { versionId: String(row.version_id) } : {}),
    };
  }

  saveAudit(ledger: AuditLedger): StoredAuditRevision {
    this.assertOpen();
    const validation = validateAuditLedger(ledger);
    if (!validation.valid) {
      throw new TypeError('Audit Ledger validation failed: ' + validation.issues.map((x) => x.code + ':' + x.entityId).join(', '));
    }
    for (const artifact of ledger.artifacts ?? []) {
      const storedRow = this.db.prepare('SELECT * FROM artifacts WHERE artifact_id = ?').get(artifact.id) as Record<string, unknown> | undefined;
      const stored = storedRow ? this.mapArtifact(storedRow) : undefined;
      if (!stored || storedRow?.audit_id !== ledger.auditId || stored.contentHash !== artifact.contentHash
        || stored.role !== artifact.role || stored.uri !== artifact.uri
        || stored.mediaType !== artifact.mediaType || stored.versionId !== artifact.versionId) {
        throw new Error('Audit references an artifact that is not durably stored or whose metadata differs: ' + artifact.id);
      }
    }
    if (ledger.status === 'completed' && !(ledger.artifacts ?? []).some((x) => x.id === ledger.document.artifactId && x.role === 'original_document')) {
      throw new Error('Completed audit must include its immutable original-document artifact.');
    }
    const json = JSON.stringify(ledger);
    const ledgerHash = sha256(json);
    const createdAt = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db.prepare('SELECT latest_revision, created_at FROM audits WHERE audit_id = ?').get(ledger.auditId) as Record<string, unknown> | undefined;
      const revision = Number(existing?.latest_revision ?? 0) + 1;
      if (existing) {
        this.db.prepare('UPDATE audits SET latest_revision = ?, updated_at = ? WHERE audit_id = ?').run(revision, createdAt, ledger.auditId);
      } else {
        this.db.prepare('INSERT INTO audits(audit_id,latest_revision,created_at,updated_at) VALUES(?,?,?,?)').run(ledger.auditId, revision, createdAt, createdAt);
      }
      this.db.prepare('INSERT INTO audit_revisions(audit_id,revision,ledger_json,ledger_hash,created_at) VALUES(?,?,?,?,?)')
        .run(ledger.auditId, revision, json, ledgerHash, createdAt);
      this.db.exec('COMMIT');
      return { auditId: ledger.auditId, revision, ledgerHash, createdAt };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  loadAudit(auditId: string, revision?: number): AuditLedger | undefined {
    this.assertOpen();
    const row = revision === undefined
      ? this.db.prepare('SELECT ledger_json, ledger_hash FROM audit_revisions WHERE audit_id = ? ORDER BY revision DESC LIMIT 1').get(auditId)
      : this.db.prepare('SELECT ledger_json, ledger_hash FROM audit_revisions WHERE audit_id = ? AND revision = ?').get(auditId, revision);
    const record = row as Record<string, unknown> | undefined;
    if (!record) return undefined;
    const json = String(record.ledger_json);
    if (sha256(json) !== record.ledger_hash) throw new Error('Audit revision integrity check failed: ' + auditId);
    return JSON.parse(json) as AuditLedger;
  }

  listAuditRevisions(auditId: string): StoredAuditRevision[] {
    this.assertOpen();
    return (this.db.prepare('SELECT revision, ledger_hash, created_at FROM audit_revisions WHERE audit_id = ? ORDER BY revision ASC').all(auditId) as Record<string, unknown>[])
      .map((row) => ({ auditId, revision: Number(row.revision), ledgerHash: String(row.ledger_hash), createdAt: String(row.created_at) }));
  }

  saveConsistencyReview(run: ConsistencyReviewRun): StoredAuditRevision {
    this.assertOpen();
    const issues = validateConsistencyReview(run);
    if (issues.length) throw new TypeError('Consistency review validation failed: ' + issues.join(', '));
    for (const source of run.sourceAuditRevisions) {
      const row = this.db.prepare('SELECT ledger_hash, ledger_json FROM audit_revisions WHERE audit_id = ? AND revision = ?').get(source.auditId, source.revision) as Record<string, unknown> | undefined;
      if (!row || row.ledger_hash !== source.ledgerHash) {
        throw new Error('Consistency review references a missing or changed source audit revision: ' + source.auditId + ':' + source.revision);
      }
    }
    const sourceLedgers = new Map<string, AuditLedger>();
    for (const source of run.sourceAuditRevisions) {
      const row = this.db.prepare('SELECT ledger_json FROM audit_revisions WHERE audit_id = ? AND revision = ?').get(source.auditId, source.revision) as Record<string, unknown>;
      sourceLedgers.set(source.auditId, JSON.parse(String(row.ledger_json)) as AuditLedger);
    }
    for (const assertion of run.assertions) {
      const ledger = sourceLedgers.get(assertion.sourceAuditId);
      if (!ledger || ledger.document.document.documentId !== assertion.sourceDocumentId) {
        throw new Error('Consistency assertion source document does not match its pinned audit revision: ' + assertion.id);
      }
      if (assertion.targetKind === 'claim') {
        const claim = ledger.claims.find((x) => x.id === assertion.targetId);
        if (!claim || (!claim.text.includes(assertion.sourceQuote) && claim.location.quote !== assertion.sourceQuote)) {
          throw new Error('Consistency assertion does not resolve to its source Claim and quote: ' + assertion.id);
        }
      } else {
        const relation = (ledger.relationAssertions ?? []).find((x) => x.id === assertion.targetId);
        if (!relation || relation.sourceQuote !== assertion.sourceQuote) {
          throw new Error('Consistency assertion does not resolve to its source RelationAssertion and quote: ' + assertion.id);
        }
      }
    }
    const availablePassageIds = new Set([...sourceLedgers.values()].flatMap((ledger) => ledger.passages.map((x) => x.id)));
    for (const resolution of run.resolutions) {
      for (const passageId of resolution.evidencePassageIds) {
        if (!availablePassageIds.has(passageId)) {
          throw new Error('Consistency resolution refers to a passage outside its pinned source audits: ' + passageId);
        }
      }
    }
    const json = JSON.stringify(run);
    const ledgerHash = sha256(json);
    const createdAt = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db.prepare('SELECT latest_revision FROM consistency_reviews WHERE review_id = ?').get(run.reviewId) as Record<string, unknown> | undefined;
      const revision = Number(existing?.latest_revision ?? 0) + 1;
      if (existing) {
        this.db.prepare('UPDATE consistency_reviews SET latest_revision = ?, updated_at = ? WHERE review_id = ?').run(revision, createdAt, run.reviewId);
      } else {
        this.db.prepare('INSERT INTO consistency_reviews(review_id,latest_revision,created_at,updated_at) VALUES(?,?,?,?)').run(run.reviewId, revision, createdAt, createdAt);
      }
      this.db.prepare('INSERT INTO consistency_review_revisions(review_id,revision,review_json,review_hash,created_at) VALUES(?,?,?,?,?)')
        .run(run.reviewId, revision, json, ledgerHash, createdAt);
      this.db.exec('COMMIT');
      return { auditId: run.reviewId, revision, ledgerHash, createdAt };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  loadConsistencyReview(reviewId: string, revision?: number): ConsistencyReviewRun | undefined {
    this.assertOpen();
    const row = revision === undefined
      ? this.db.prepare('SELECT review_json, review_hash FROM consistency_review_revisions WHERE review_id = ? ORDER BY revision DESC LIMIT 1').get(reviewId)
      : this.db.prepare('SELECT review_json, review_hash FROM consistency_review_revisions WHERE review_id = ? AND revision = ?').get(reviewId, revision);
    const record = row as Record<string, unknown> | undefined;
    if (!record) return undefined;
    const json = String(record.review_json);
    if (sha256(json) !== record.review_hash) throw new Error('Consistency review integrity check failed: ' + reviewId);
    return JSON.parse(json) as ConsistencyReviewRun;
  }

  listConsistencyReviewRevisions(reviewId: string): StoredAuditRevision[] {
    this.assertOpen();
    return (this.db.prepare('SELECT revision, review_hash, created_at FROM consistency_review_revisions WHERE review_id = ? ORDER BY revision ASC').all(reviewId) as Record<string, unknown>[])
      .map((row) => ({ auditId: reviewId, revision: Number(row.revision), ledgerHash: String(row.review_hash), createdAt: String(row.created_at) }));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
