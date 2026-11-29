import type { AuditLedger, RelationAssertion } from './audit.js';

export type ConsistencyFindingKind =
  | 'corroborates'
  | 'polarity_conflict'
  | 'numeric_conflict'
  | 'temporal_difference'
  | 'scope_difference'
  | 'context_incomplete'
  | 'shared_upstream_source';

export interface ConsistencyAssertion {
  id: string;
  targetKind: 'claim' | 'relation_assertion';
  targetId: string;
  subject: string;
  predicate: string;
  object: string;
  sourceDocumentId: string;
  sourceQuote: string;
  polarity?: 'affirmed' | 'negated';
  value?: number;
  unit?: string;
  validFrom?: string;
  validTo?: string;
  period?: string;
  scope?: string;
  /** Stable upstream source IDs, not merely URLs of derivative copies. */
  sourceLineageIds?: string[];
}

export interface CrossDocumentConsistencyFinding {
  id: string;
  kind: ConsistencyFindingKind;
  assertionIds: [string, string];
  targetRefs: Array<{ kind: 'claim' | 'relation_assertion'; id: string }>;
  documentIds: [string, string];
  rationale: string;
  requiresReview: true;
}

/** Normalize only formatting/case; semantic equivalence remains an extraction/review task. */
export function normalizeConsistencyKey(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
}

function datesOverlap(a: ConsistencyAssertion, b: ConsistencyAssertion): boolean | undefined {
  if (!a.validFrom && !a.validTo || !b.validFrom && !b.validTo) return undefined;
  const aStart = a.validFrom ? Date.parse(a.validFrom) : Number.NEGATIVE_INFINITY;
  const aEnd = a.validTo ? Date.parse(a.validTo) : Number.POSITIVE_INFINITY;
  const bStart = b.validFrom ? Date.parse(b.validFrom) : Number.NEGATIVE_INFINITY;
  const bEnd = b.validTo ? Date.parse(b.validTo) : Number.POSITIVE_INFINITY;
  if ([aStart, aEnd, bStart, bEnd].some((x) => Number.isNaN(x))) return undefined;
  return aStart <= bEnd && bStart <= aEnd;
}

function makeFinding(
  kind: ConsistencyFindingKind,
  a: ConsistencyAssertion,
  b: ConsistencyAssertion,
  rationale: string,
): CrossDocumentConsistencyFinding {
  const [left, right] = [a, b].sort((x, y) => x.id.localeCompare(y.id));
  return {
    id: 'consistency:' + [left.id, right.id].join(':'),
    kind,
    assertionIds: [left.id, right.id],
    targetRefs: [
      { kind: left.targetKind, id: left.targetId },
      { kind: right.targetKind, id: right.targetId },
    ],
    documentIds: [left.sourceDocumentId, right.sourceDocumentId],
    rationale,
    requiresReview: true,
  };
}

/**
 * Deterministic comparison for already-extracted candidate assertions.
 * It deliberately does not perform semantic entity/predicate matching or decide truth.
 */
export function compareCrossDocumentAssertions(
  assertions: readonly ConsistencyAssertion[],
): CrossDocumentConsistencyFinding[] {
  const findings: CrossDocumentConsistencyFinding[] = [];
  const seen = new Set<string>();
  const groups = new Map<string, ConsistencyAssertion[]>();
  for (const item of assertions) {
    if (!item.id || !item.sourceDocumentId || !item.subject || !item.predicate || !item.object) continue;
    const key = [
      normalizeConsistencyKey(item.subject),
      normalizeConsistencyKey(item.predicate),
      normalizeConsistencyKey(item.object),
    ].join('|');
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const a = group[i];
        const b = group[j];
        if (a.sourceDocumentId === b.sourceDocumentId) continue;
        const pairKey = [a.id, b.id].sort().join('|');
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);

        const commonLineage = (a.sourceLineageIds ?? []).filter((x) => (b.sourceLineageIds ?? []).includes(x));
        if (commonLineage.length) {
          findings.push(makeFinding('shared_upstream_source', a, b,
            'Both documents derive from the same upstream source: ' + commonLineage.join(', ') + '. This is not independent corroboration.'));
          continue;
        }

        const sameScope = normalizeConsistencyKey(a.scope ?? '') === normalizeConsistencyKey(b.scope ?? '');
        if (!sameScope) {
          findings.push(makeFinding('scope_difference', a, b,
            'The assertions have different or incomplete scope metadata; do not compare them as a contradiction until scope equivalence is established.'));
          continue;
        }

        const overlap = datesOverlap(a, b);
        if (overlap === false) {
          findings.push(makeFinding('temporal_difference', a, b,
            'The assertions refer to non-overlapping validity periods; this is not a contradiction by itself.'));
          continue;
        }
        if (overlap === undefined && (a.validFrom || a.validTo || b.validFrom || b.validTo)) {
          findings.push(makeFinding('context_incomplete', a, b,
            'At least one validity date is invalid or incomplete; temporal comparability is unknown.'));
          continue;
        }

        if (a.polarity && b.polarity && a.polarity !== b.polarity) {
          findings.push(makeFinding('polarity_conflict', a, b,
            'The same normalized assertion is affirmed in one document and negated in another.'));
          continue;
        }
        if (a.value !== undefined && b.value !== undefined
          && normalizeConsistencyKey(a.unit ?? '') === normalizeConsistencyKey(b.unit ?? '')
          && a.value !== b.value) {
          findings.push(makeFinding('numeric_conflict', a, b,
            'The same normalized assertion reports different values with matching units and scope. Check period, rounding and source definitions before deciding.'));
          continue;
        }
        if (a.polarity && b.polarity && a.polarity === b.polarity) {
          findings.push(makeFinding('corroborates', a, b,
            'Both documents make the same normalized assertion. Source independence still requires separate review.'));
        } else {
          findings.push(makeFinding('context_incomplete', a, b,
            'The normalized assertions match, but there is insufficient metadata to establish independent corroboration.'));
        }
      }
    }
  }
  return findings;
}

function fromRelation(relation: RelationAssertion, sourceLineageIds: string[] = []): ConsistencyAssertion {
  return {
    id: relation.id,
    targetKind: 'relation_assertion',
    targetId: relation.id,
    subject: relation.subject,
    predicate: relation.predicate,
    object: relation.object,
    sourceDocumentId: relation.sourceDocumentId,
    sourceQuote: relation.sourceQuote,
    ...(relation.polarity ? { polarity: relation.polarity } : {}),
    ...(relation.value !== undefined ? { value: relation.value } : {}),
    ...(relation.unit ? { unit: relation.unit } : {}),
    ...(relation.validFrom ? { validFrom: relation.validFrom } : {}),
    ...(relation.validTo ? { validTo: relation.validTo } : {}),
    ...(relation.scope ? { scope: relation.scope } : {}),
    sourceLineageIds,
  };
}

/** Build comparable assertions from relation records; lineage is supplied by the host source resolver. */
export function consistencyAssertionsFromLedger(
  ledger: AuditLedger,
  sourceLineageByDocument: Record<string, string[]> = {},
): ConsistencyAssertion[] {
  return (ledger.relationAssertions ?? []).map((relation) =>
    fromRelation(relation, sourceLineageByDocument[relation.sourceDocumentId] ?? []));
}
