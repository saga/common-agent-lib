import type { SourceKind } from './index.js';
import { createHash } from 'node:crypto';

export type TrustSourceLevel = 'unquestionable' | 'very_high' | 'reference';
export type TrustSourceReviewStatus = 'approved' | 'revoked';

export interface TrustSourceReview {
  revision: number;
  status: TrustSourceReviewStatus;
  trustLevel: TrustSourceLevel;
  reviewerKind: 'human';
  reviewedBy: string;
  reviewedAt: string;
  rationale: string;
}

export interface TrustSourceMetadata {
  schemaVersion: 1;
  id: string;
  title: string;
  originalUrl?: string;
  author?: string;
  publisher?: string;
  originalPublishedAt?: string;
  originalUpdatedAt?: string;
  acquiredAt: string;
  originalFileName: string;
  mediaType: string;
  sourceKind: SourceKind;
  isPrimarySource: boolean;
  language?: string;
  tags: string[];
  scope: string[];
  notes?: string;
  derivedFrom: string[];
  contentHash: string;
  sizeBytes: number;
  reviewHistory: TrustSourceReview[];
}

export type TrustSourceKind = SourceKind;

export interface TrustSourceSnapshot {
  id: string;
  title: string;
  originalUrl?: string;
  author?: string;
  publisher?: string;
  originalPublishedAt?: string;
  originalUpdatedAt?: string;
  acquiredAt: string;
  originalFileName: string;
  mediaType: string;
  sourceKind: SourceKind;
  isPrimarySource: boolean;
  language?: string;
  tags: string[];
  scope: string[];
  notes?: string;
  derivedFrom: string[];
  contentHash: string;
  sizeBytes: number;
  reviewRevision: number;
  reviewStatus: TrustSourceReviewStatus;
  reviewerKind: 'human';
  trustLevel: TrustSourceLevel;
  reviewedBy: string;
  reviewedAt: string;
  reviewRationale: string;
  metadataHash: string;
}

export interface TrustedSourceReference {
  id: string;
  contentHash: string;
  reviewRevision: number;
  metadataHash: string;
}

export interface AddTrustSourceInput {
  id?: string;
  title: string;
  bytes: Uint8Array;
  originalFileName: string;
  mediaType: string;
  originalUrl?: string;
  author?: string;
  publisher?: string;
  originalPublishedAt?: string;
  originalUpdatedAt?: string;
  sourceKind?: SourceKind;
  isPrimarySource?: boolean;
  language?: string;
  tags?: string[];
  scope?: string[];
  notes?: string;
  derivedFrom?: string[];
  trustLevel: TrustSourceLevel;
  reviewerKind: 'human';
  reviewedBy: string;
  reviewedAt?: string;
  reviewRationale: string;
  acquiredAt?: string;
}

export interface ReviewTrustSourceInput {
  status: TrustSourceReviewStatus;
  reviewerKind: 'human';
  reviewedBy: string;
  reviewedAt?: string;
  trustLevel?: TrustSourceLevel;
  rationale: string;
}

export interface LocalTrustSourceLibraryOptions {
  directory: string;
}

export interface ListTrustSourcesOptions {
  includeRevoked?: boolean;
}

/** Stable hash of the trust-source metadata snapshot, excluding its own hash field. */
export function computeTrustSourceSnapshotHash(
  snapshot: Omit<TrustSourceSnapshot, 'metadataHash'> | TrustSourceSnapshot,
): string {
  const { metadataHash: _metadataHash, ...payload } = snapshot as TrustSourceSnapshot;
  return 'sha256:' + createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
