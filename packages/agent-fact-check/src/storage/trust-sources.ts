import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { EvidenceSource, SourceKind } from '../index.js';
import { computeTrustSourceSnapshotHash } from '../trust-sources.js';
import type {
  AddTrustSourceInput, ListTrustSourcesOptions, LocalTrustSourceLibraryOptions,
  ReviewTrustSourceInput, TrustSourceMetadata, TrustSourceReview, TrustSourceSnapshot,
  TrustSourceLevel, TrustedSourceReference,
} from '../trust-sources.js';

const TRUST_LEVELS: readonly string[] = ['unquestionable', 'very_high', 'reference'];
const SOURCE_KINDS: readonly SourceKind[] = [
  'primary', 'regulatory', 'audited_financial', 'peer_reviewed', 'official_statistics',
  'research_organization', 'industry_report', 'news', 'technical_documentation', 'other',
];

const sha256 = (bytes: Uint8Array | string): string =>
  'sha256:' + createHash('sha256').update(bytes).digest('hex');

function requireText(value: string, name: string): string {
  if (!value?.trim()) throw new TypeError(name + ' is required.');
  return value.trim();
}

function requireTimestamp(value: string | undefined, name: string, fallback?: string): string {
  const timestamp = value ?? fallback;
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) {
    throw new TypeError(name + ' must be a valid ISO-compatible timestamp.');
  }
  return new Date(timestamp).toISOString();
}

function validateTrustLevel(value: TrustSourceLevel): void {
  if (!TRUST_LEVELS.includes(value)) throw new TypeError('Unknown trust-source level.');
}

function validateId(id: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(id) || id === '.' || id === '..') {
    throw new TypeError('Trust source ID must be a safe directory name (1-100 letters, digits, dot, underscore or hyphen).');
  }
  return id;
}

function validateOriginalUrl(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError('originalUrl must use HTTP or HTTPS.');
  }
  return parsed.href;
}

function atomicWrite(filename: string, bytes: Uint8Array): void {
  mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const temporary = filename + '.' + process.pid + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
    renameSync(temporary, filename);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

function assertRegularFile(filename: string): void {
  const stat = lstatSync(filename);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Trust source path must be a regular file, not a symlink: ' + filename);
}

function assertDirectory(dirname: string): void {
  const stat = lstatSync(dirname);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Trust source path must be a real directory, not a symlink: ' + dirname);
}

/**
 * Local, append-review-history trust-source library.
 *
 * Each source has an immutable content file and a metadata.json sidecar under:
 *   <directory>/sources/<id>/{content,metadata.json}
 *
 * Trust labels are human review annotations, not factual verdicts and not
 * permission to skip claim-level evidence matching or contradiction checks.
 */
export class LocalTrustSourceLibrary {
  readonly directory: string;
  readonly sourcesDirectory: string;

  constructor(options: LocalTrustSourceLibraryOptions) {
    if (!options.directory?.trim()) throw new TypeError('directory is required.');
    this.directory = path.resolve(options.directory);
    this.sourcesDirectory = path.join(this.directory, 'sources');
    mkdirSync(this.sourcesDirectory, { recursive: true, mode: 0o700 });
    assertDirectory(this.directory);
    assertDirectory(this.sourcesDirectory);
    chmodSync(this.directory, 0o700);
    chmodSync(this.sourcesDirectory, 0o700);
  }

  add(input: AddTrustSourceInput): TrustSourceMetadata {
    const id = validateId(input.id ?? randomUUID());
    if (existsSync(path.join(this.sourcesDirectory, id))) throw new Error('Trust source already exists: ' + id);
    const bytes = Buffer.from(input.bytes);
    if (bytes.length === 0) throw new TypeError('Trust source content must not be empty.');
    validateTrustLevel(input.trustLevel);
    if (input.reviewerKind !== 'human') throw new TypeError('Trust source approval must be attributed to a human reviewer.');
    const sourceKind = input.sourceKind ?? 'other';
    if (!SOURCE_KINDS.includes(sourceKind)) throw new TypeError('Unknown trust-source kind.');
    const suppliedFileName = requireText(input.originalFileName, 'originalFileName');
    const originalFileName = path.basename(suppliedFileName);
    if (originalFileName !== suppliedFileName || suppliedFileName.includes('/') || suppliedFileName.includes('\\') || suppliedFileName.includes('\0')) {
      throw new TypeError('originalFileName must be a filename, not a path.');
    }
    const reviewedBy = requireText(input.reviewedBy, 'reviewedBy');
    const acquiredAt = requireTimestamp(input.acquiredAt, 'acquiredAt', new Date().toISOString());
    const reviewedAt = requireTimestamp(input.reviewedAt, 'reviewedAt', acquiredAt);
    const reviewRationale = requireText(input.reviewRationale, 'reviewRationale');
    if (input.originalPublishedAt) requireTimestamp(input.originalPublishedAt, 'originalPublishedAt');
    if (input.originalUpdatedAt) requireTimestamp(input.originalUpdatedAt, 'originalUpdatedAt');
    const originalUrl = validateOriginalUrl(input.originalUrl);
    const metadata: TrustSourceMetadata = {
      schemaVersion: 1,
      id,
      title: requireText(input.title, 'title'),
      ...(originalUrl ? { originalUrl } : {}),
      ...(input.author?.trim() ? { author: input.author.trim() } : {}),
      ...(input.publisher?.trim() ? { publisher: input.publisher.trim() } : {}),
      ...(input.originalPublishedAt ? { originalPublishedAt: new Date(input.originalPublishedAt).toISOString() } : {}),
      ...(input.originalUpdatedAt ? { originalUpdatedAt: new Date(input.originalUpdatedAt).toISOString() } : {}),
      acquiredAt,
      originalFileName,
      mediaType: requireText(input.mediaType, 'mediaType'),
      sourceKind,
      isPrimarySource: input.isPrimarySource ?? false,
      ...(input.language?.trim() ? { language: input.language.trim() } : {}),
      tags: [...new Set(input.tags ?? [])],
      scope: [...new Set(input.scope ?? [])],
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      derivedFrom: [...new Set(input.derivedFrom ?? [])],
      contentHash: sha256(bytes),
      sizeBytes: bytes.byteLength,
      reviewHistory: [{
        revision: 1,
        status: 'approved',
        trustLevel: input.trustLevel,
        reviewerKind: input.reviewerKind,
        reviewedBy,
        reviewedAt,
        rationale: reviewRationale,
      }],
    };
    const sourceDirectory = path.join(this.sourcesDirectory, id);
    mkdirSync(sourceDirectory, { mode: 0o700 });
    try {
      atomicWrite(path.join(sourceDirectory, 'content'), bytes);
      atomicWrite(path.join(sourceDirectory, 'metadata.json'), Buffer.from(JSON.stringify(metadata, null, 2) + '\n'));
      return metadata;
    } catch (error) {
      rmSync(sourceDirectory, { recursive: true, force: true });
      throw error;
    }
  }

  get(id: string): TrustSourceMetadata | undefined {
    const safeId = validateId(id);
    const sourceDirectory = path.join(this.sourcesDirectory, safeId);
    if (!existsSync(sourceDirectory)) return undefined;
    assertDirectory(sourceDirectory);
    const metadataPath = path.join(sourceDirectory, 'metadata.json');
    assertRegularFile(metadataPath);
    const metadata = JSON.parse(readFileSync(metadataPath, 'utf8')) as TrustSourceMetadata;
    const reviewsValid = Array.isArray(metadata.reviewHistory) && metadata.reviewHistory.length > 0
      && metadata.reviewHistory.every((review, index) => review.revision === index + 1
        && ['approved', 'revoked'].includes(review.status)
        && review.reviewerKind === 'human'
        && TRUST_LEVELS.includes(review.trustLevel)
        && Boolean(review.reviewedBy?.trim())
        && Number.isFinite(Date.parse(review.reviewedAt))
        && Boolean(review.rationale?.trim()));
    const originalFileName = metadata.originalFileName;
    const fileNameValid = typeof originalFileName === 'string' && originalFileName.trim().length > 0
      && path.basename(originalFileName) === originalFileName
      && !originalFileName.includes('/') && !originalFileName.includes('\\') && !originalFileName.includes('\0');
    const timestampsValid = Number.isFinite(Date.parse(metadata.acquiredAt))
      && (!metadata.originalPublishedAt || Number.isFinite(Date.parse(metadata.originalPublishedAt)))
      && (!metadata.originalUpdatedAt || Number.isFinite(Date.parse(metadata.originalUpdatedAt)));
    const collectionsValid = Array.isArray(metadata.tags) && metadata.tags.every((x) => typeof x === 'string')
      && Array.isArray(metadata.scope) && metadata.scope.every((x) => typeof x === 'string')
      && Array.isArray(metadata.derivedFrom) && metadata.derivedFrom.every((x) => typeof x === 'string');
    if (metadata.schemaVersion !== 1 || metadata.id !== safeId || !reviewsValid
      || !metadata.title?.trim() || !metadata.mediaType?.trim() || !fileNameValid
      || !SOURCE_KINDS.includes(metadata.sourceKind) || typeof metadata.isPrimarySource !== 'boolean'
      || !timestampsValid || !collectionsValid
      || (metadata.originalUrl ? validateOriginalUrl(metadata.originalUrl) !== metadata.originalUrl : false)
      || !/^sha256:[a-f0-9]{64}$/.test(metadata.contentHash)
      || !Number.isSafeInteger(metadata.sizeBytes) || metadata.sizeBytes <= 0) {
      throw new Error('Invalid trust-source metadata: ' + safeId);
    }
    return metadata;
  }

  list(options: ListTrustSourcesOptions = {}): TrustSourceMetadata[] {
    const entries = readdirSync(this.sourcesDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => this.get(entry.name))
      .filter((item): item is TrustSourceMetadata => Boolean(item));
    return entries
      .filter((item) => options.includeRevoked || item.reviewHistory[item.reviewHistory.length - 1].status === 'approved')
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  readContent(id: string, options: { allowRevoked?: boolean } = {}): Uint8Array {
    const metadata = this.get(id);
    if (!metadata) throw new Error('Unknown trust source: ' + id);
    const review = metadata.reviewHistory[metadata.reviewHistory.length - 1];
    if (review.status !== 'approved' && !options.allowRevoked) {
      throw new Error('Trust source is revoked: ' + id);
    }
    const contentPath = path.join(this.sourcesDirectory, metadata.id, 'content');
    assertRegularFile(contentPath);
    const bytes = new Uint8Array(readFileSync(contentPath));
    if (sha256(bytes) !== metadata.contentHash || bytes.byteLength !== metadata.sizeBytes) {
      throw new Error('Trust source content integrity check failed: ' + id);
    }
    return bytes;
  }

  review(id: string, input: ReviewTrustSourceInput): TrustSourceMetadata {
    if (input.reviewerKind !== 'human') throw new TypeError('Trust source review must be attributed to a human reviewer.');
    if (!['approved', 'revoked'].includes(input.status)) throw new TypeError('Unknown trust-source review status.');
    const current = this.get(id);
    if (!current) throw new Error('Unknown trust source: ' + id);
    if (input.trustLevel) validateTrustLevel(input.trustLevel);
    const latest = current.reviewHistory[current.reviewHistory.length - 1];
    const review: TrustSourceReview = {
      revision: latest.revision + 1,
      status: input.status,
      trustLevel: input.trustLevel ?? latest.trustLevel,
      reviewerKind: input.reviewerKind,
      reviewedBy: requireText(input.reviewedBy, 'reviewedBy'),
      reviewedAt: requireTimestamp(input.reviewedAt, 'reviewedAt', new Date().toISOString()),
      rationale: requireText(input.rationale, 'rationale'),
    };
    const updated: TrustSourceMetadata = { ...current, reviewHistory: [...current.reviewHistory, review] };
    const sourceDirectory = path.join(this.sourcesDirectory, current.id);
    assertDirectory(sourceDirectory);
    atomicWrite(path.join(sourceDirectory, 'metadata.json'), Buffer.from(JSON.stringify(updated, null, 2) + '\n'));
    return updated;
  }

  snapshot(id: string): TrustSourceSnapshot {
    const metadata = this.get(id);
    if (!metadata) throw new Error('Unknown trust source: ' + id);
    const review = metadata.reviewHistory[metadata.reviewHistory.length - 1];
    if (review.status !== 'approved') throw new Error('Only approved trust sources can be snapshotted for trusted use.');
    this.readContent(id);
    const snapshotPayload = {
      id: metadata.id,
      title: metadata.title,
      ...(metadata.originalUrl ? { originalUrl: metadata.originalUrl } : {}),
      ...(metadata.author ? { author: metadata.author } : {}),
      ...(metadata.publisher ? { publisher: metadata.publisher } : {}),
      ...(metadata.originalPublishedAt ? { originalPublishedAt: metadata.originalPublishedAt } : {}),
      ...(metadata.originalUpdatedAt ? { originalUpdatedAt: metadata.originalUpdatedAt } : {}),
      acquiredAt: metadata.acquiredAt,
      originalFileName: metadata.originalFileName,
      mediaType: metadata.mediaType,
      sourceKind: metadata.sourceKind,
      isPrimarySource: metadata.isPrimarySource,
      ...(metadata.language ? { language: metadata.language } : {}),
      tags: [...metadata.tags],
      scope: [...metadata.scope],
      ...(metadata.notes ? { notes: metadata.notes } : {}),
      derivedFrom: [...metadata.derivedFrom],
      contentHash: metadata.contentHash,
      sizeBytes: metadata.sizeBytes,
      reviewRevision: review.revision,
      reviewStatus: review.status,
      reviewerKind: review.reviewerKind,
      trustLevel: review.trustLevel,
      reviewedBy: review.reviewedBy,
      reviewedAt: review.reviewedAt,
      reviewRationale: review.rationale,
    };
    return { ...snapshotPayload, metadataHash: computeTrustSourceSnapshotHash(snapshotPayload) };
  }

  toEvidenceSource(id: string, accessedAt = new Date().toISOString()): EvidenceSource {
    const snapshot = this.snapshot(id);
    return {
      id: 'trust-source:' + snapshot.id + ':' + snapshot.contentHash.slice(7, 19),
      title: snapshot.title,
      uri: snapshot.originalUrl ?? 'trust-source://' + snapshot.id + '/' + snapshot.contentHash.slice(7),
      ...(snapshot.publisher ? { publisher: snapshot.publisher } : {}),
      ...(snapshot.author ? { authors: [snapshot.author] } : {}),
      sourceKind: snapshot.sourceKind,
      ...(snapshot.originalPublishedAt ? { publishedAt: snapshot.originalPublishedAt } : {}),
      accessedAt: requireTimestamp(accessedAt, 'accessedAt'),
      contentHash: snapshot.contentHash,
      ...(snapshot.language ? { language: snapshot.language } : {}),
      isPrimarySource: snapshot.isPrimarySource,
      derivedFrom: [...snapshot.derivedFrom],
      trustSourceRef: {
        id: snapshot.id, contentHash: snapshot.contentHash,
        reviewRevision: snapshot.reviewRevision, metadataHash: snapshot.metadataHash,
      },
    };
  }
}
