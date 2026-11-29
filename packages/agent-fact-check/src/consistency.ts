import type { AuditLedger, RelationAssertion } from './audit.js';
import { buildEvidenceSourceLineage } from './source-lineage.js';
import type { EvidenceSourceLineage } from './source-lineage.js';
import type { AssessmentActor } from './index.js';

export type ConsistencyFindingKind =
  | 'corroborates'
  | 'polarity_conflict'
  | 'direction_conflict'
  | 'numeric_conflict'
  | 'categorical_conflict'
  | 'temporal_difference'
  | 'scope_difference'
  | 'context_incomplete'
  | 'independence_unknown'
  | 'shared_upstream_source';

export interface ConsistencyAssertion {
  id: string;
  targetKind: 'claim' | 'relation_assertion';
  targetId: string;
  subject: string;
  predicate: string;
  object: string;
  sourceAuditId: string;
  sourceDocumentId: string;
  sourceQuote: string;
  polarity?: 'affirmed' | 'negated';
  /** Set only when the normalized predicate is known to be directional. */
  directional?: boolean;
  /** True only when the domain says this predicate has one value per subject/scope/time. */
  singleValued?: boolean;
  value?: number;
  unit?: string;
  validFrom?: string;
  validTo?: string;
  period?: string;
  scope?: string;
  /** Stable upstream source IDs, including the source itself, not merely derivative URLs. */
  sourceLineageIds?: string[];
  /** Only verified_independent permits a corroboration finding. Missing means unknown. */
  independenceStatus?: 'verified_independent' | 'known_dependent' | 'unknown';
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
        const sameObject = normalizeConsistencyKey(a.object) === normalizeConsistencyKey(b.object);
        const numericComparison = a.value !== undefined && b.value !== undefined;
        const categoricalComparison = !sameObject && !numericComparison
          && a.singleValued === true && b.singleValued === true;
        if (!sameObject && !numericComparison && !categoricalComparison) continue;
        const pairKey = [a.id, b.id].sort().join('|');
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);

        const commonLineage = (a.sourceLineageIds ?? []).filter((x) => (b.sourceLineageIds ?? []).includes(x));
        if (commonLineage.length) {
          findings.push(makeFinding('shared_upstream_source', a, b,
            'Both documents derive from the same upstream source: ' + commonLineage.join(', ') + '. This is not independent corroboration.'));
          continue;
        }

        if (a.period !== b.period) {
          findings.push(makeFinding(a.period && b.period ? 'temporal_difference' : 'context_incomplete', a, b,
            a.period && b.period ? 'The assertions refer to different reporting periods.' : 'Reporting-period metadata is missing on one assertion.'));
          continue;
        }
        const sameScope = normalizeConsistencyKey(a.scope ?? '') === normalizeConsistencyKey(b.scope ?? '');
        if (!sameScope) {
          findings.push(makeFinding(a.scope && b.scope ? 'scope_difference' : 'context_incomplete', a, b,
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
        if (numericComparison && (!a.unit?.trim() || !b.unit?.trim()
          || normalizeConsistencyKey(a.unit) !== normalizeConsistencyKey(b.unit))) {
          findings.push(makeFinding('context_incomplete', a, b, 'Numeric assertions use different or missing units and cannot be compared safely.'));
          continue;
        }
        if (numericComparison && (!a.scope?.trim() || !b.scope?.trim()
          || (!(a.period && b.period && a.period === b.period) && overlap !== true))) {
          findings.push(makeFinding('context_incomplete', a, b, 'Numeric assertions need an explicit matching scope and reporting period or overlapping validity dates.'));
          continue;
        }
        if (numericComparison && a.value !== b.value) {
          findings.push(makeFinding('numeric_conflict', a, b,
            'The same normalized assertion reports different values with matching units and scope. Check period, rounding and source definitions before deciding.'));
          continue;
        }
        if (categoricalComparison) {
          findings.push(makeFinding('categorical_conflict', a, b,
            'The same single-valued predicate has different object values for the same subject, period and scope. Confirm predicate cardinality and entity identity before deciding.'));
          continue;
        }
        if (sameObject && a.polarity && b.polarity && a.polarity === b.polarity
          && a.independenceStatus === 'verified_independent'
          && b.independenceStatus === 'verified_independent') {
          findings.push(makeFinding('corroborates', a, b,
            'Both documents make the same normalized assertion and both source lineages were explicitly reviewed as independent.'));
        } else if (sameObject && a.polarity && b.polarity && a.polarity === b.polarity) {
          findings.push(makeFinding('independence_unknown', a, b,
            'The assertions match, but at least one source lineage has not been verified independent. Do not count this as independent corroboration.'));
        } else {
          findings.push(makeFinding('context_incomplete', a, b,
            'The normalized assertions match, but there is insufficient metadata to establish comparable assertions or independent corroboration.'));
        }
      }
    }
  }
  const directedPairs = new Map<string, ConsistencyAssertion[]>();
  for (const item of assertions) {
    if (!item.directional) continue;
    const pair = [normalizeConsistencyKey(item.subject), normalizeConsistencyKey(item.object)].sort().join('|');
    const key = normalizeConsistencyKey(item.predicate) + '|' + pair;
    const group = directedPairs.get(key) ?? [];
    group.push(item);
    directedPairs.set(key, group);
  }
  for (const group of directedPairs.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const a = group[i];
        const b = group[j];
        if (a.sourceDocumentId === b.sourceDocumentId) continue;
        const reversed = normalizeConsistencyKey(a.subject) === normalizeConsistencyKey(b.object)
          && normalizeConsistencyKey(a.object) === normalizeConsistencyKey(b.subject);
        if (!reversed) continue;
        const pairKey = [a.id, b.id].sort().join('|');
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);
        const commonLineage = (a.sourceLineageIds ?? []).filter((x) => (b.sourceLineageIds ?? []).includes(x));
        if (commonLineage.length) {
          findings.push(makeFinding('shared_upstream_source', a, b,
            'Both reversed assertions derive from the same upstream source: ' + commonLineage.join(', ') + '.'));
          continue;
        }
        if (a.period !== b.period) {
          findings.push(makeFinding(a.period && b.period ? 'temporal_difference' : 'context_incomplete', a, b,
            'The reversed assertions have different or incomplete reporting periods.'));
          continue;
        }
        if (normalizeConsistencyKey(a.scope ?? '') !== normalizeConsistencyKey(b.scope ?? '')) {
          findings.push(makeFinding(a.scope && b.scope ? 'scope_difference' : 'context_incomplete', a, b,
            'The reversed assertions have different or incomplete scopes.'));
          continue;
        }
        const overlap = datesOverlap(a, b);
        if (overlap === false) {
          findings.push(makeFinding('temporal_difference', a, b, 'The reversed assertions refer to non-overlapping validity periods.'));
          continue;
        }
        if (overlap === undefined && (a.validFrom || a.validTo || b.validFrom || b.validTo)) {
          findings.push(makeFinding('context_incomplete', a, b, 'The reversed assertions have incomplete validity-period metadata.'));
          continue;
        }
        findings.push(makeFinding('direction_conflict', a, b,
          'The same directional predicate is asserted with reversed subject and object. Confirm that the predicate is directional and entity resolution is correct.'));
      }
    }
  }
  return findings;
}

function fromRelation(
  relation: RelationAssertion,
  sourceAuditId: string,
  lineage: Pick<EvidenceSourceLineage, 'status' | 'sourceLineageIds'> = { status: 'unknown', sourceLineageIds: [] },
): ConsistencyAssertion {
  return {
    id: relation.id,
    targetKind: 'relation_assertion',
    targetId: relation.id,
    subject: relation.subject,
    predicate: relation.predicate,
    object: relation.object,
    sourceAuditId,
    sourceDocumentId: relation.sourceDocumentId,
    sourceQuote: relation.sourceQuote,
    ...(relation.polarity ? { polarity: relation.polarity } : {}),
    ...(relation.directional !== undefined ? { directional: relation.directional } : {}),
    ...(relation.singleValued !== undefined ? { singleValued: relation.singleValued } : {}),
    ...(relation.value !== undefined ? { value: relation.value } : {}),
    ...(relation.unit ? { unit: relation.unit } : {}),
    ...(relation.validFrom ? { validFrom: relation.validFrom } : {}),
    ...(relation.validTo ? { validTo: relation.validTo } : {}),
    ...(relation.period ? { period: relation.period } : {}),
    ...(relation.scope ? { scope: relation.scope } : {}),
    sourceLineageIds: lineage.sourceLineageIds,
    independenceStatus: lineage.status,
  };
}

function lineageForPassages(ledger: AuditLedger, passageIds: string[]): Pick<EvidenceSourceLineage, 'status' | 'sourceLineageIds'> {
  const passageById = new Map(ledger.passages.map((passage) => [passage.id, passage]));
  const sourceIds = [...new Set(passageIds
    .map((passageId) => passageById.get(passageId)?.sourceId)
    .filter((sourceId): sourceId is string => Boolean(sourceId)))];
  if (sourceIds.length === 0) return { status: 'unknown', sourceLineageIds: [] };
  const lineageBySource = buildEvidenceSourceLineage(ledger.sources);
  const records = sourceIds.map((sourceId) => lineageBySource.get(sourceId))
    .filter((item): item is EvidenceSourceLineage => Boolean(item));
  if (records.length !== sourceIds.length) return { status: 'unknown', sourceLineageIds: sourceIds.sort() };
  const status = records.every((item) => item.status === 'verified_independent')
    ? 'verified_independent'
    : records.every((item) => item.status !== 'unknown') ? 'known_dependent' : 'unknown';
  return {
    status,
    sourceLineageIds: [...new Set(records.flatMap((item) => item.sourceLineageIds))].sort(),
  };
}

/** Build relation assertions with lineage derived from the exact inspected passages used for each relation. */
export function consistencyAssertionsFromLedger(
  ledger: AuditLedger,
  sourceLineageByDocument: Record<string, string[]> = {},
): ConsistencyAssertion[] {
  return (ledger.relationAssertions ?? []).map((relation) => {
    const passageIds = (ledger.relationEvidenceLinks ?? [])
      .filter((link) => link.relationAssertionId === relation.id && link.relation !== 'irrelevant')
      .map((link) => link.evidencePassageId);
    const lineage = passageIds.length > 0
      ? lineageForPassages(ledger, passageIds)
      : {
        status: 'unknown' as const,
        sourceLineageIds: sourceLineageByDocument[relation.sourceDocumentId] ?? [],
      };
    return fromRelation(relation, ledger.auditId, lineage);
  });
}

export interface ConsistencySourceAuditRevision {
  auditId: string;
  revision: number;
  ledgerHash: string;
}
export interface ConsistencyResolution {
  id: string;
  findingId: string;
  decision: 'confirmed_conflict' | 'scope_difference' | 'temporal_difference'
    | 'shared_source' | 'false_positive' | 'unresolved';
  rationale: string;
  actor: AssessmentActor;
  resolvedAt: string;
  evidencePassageIds: string[];
  supersedesResolutionId?: string;
}
export interface ConsistencyReviewRun {
  schemaVersion: 1;
  reviewId: string;
  sourceAuditRevisions: ConsistencySourceAuditRevision[];
  assertions: ConsistencyAssertion[];
  findings: CrossDocumentConsistencyFinding[];
  resolutions: ConsistencyResolution[];
  status: 'open' | 'reviewed';
  createdAt: string;
  updatedAt: string;
}

export function validateConsistencyReview(run: ConsistencyReviewRun): string[] {
  const issues: string[] = [];
  const assertionById = new Map(run.assertions.map((x) => [x.id, x]));
  const findingIds = new Set<string>();
  const assertionIds = new Set<string>();
  const sourceAuditIds = new Set<string>();
  for (const source of run.sourceAuditRevisions) {
    if (sourceAuditIds.has(source.auditId)) issues.push('duplicate_source_audit:' + source.auditId);
    sourceAuditIds.add(source.auditId);
    if (!Number.isSafeInteger(source.revision) || source.revision < 1 || !source.ledgerHash.trim()) {
      issues.push('invalid_source_audit_revision:' + source.auditId);
    }
  }
  for (const assertion of run.assertions) {
    if (!sourceAuditIds.has(assertion.sourceAuditId)) issues.push('assertion_unknown_source_audit:' + assertion.id);
    if (assertionIds.has(assertion.id)) issues.push('duplicate_assertion:' + assertion.id);
    assertionIds.add(assertion.id);
    if (!assertion.sourceAuditId.trim() || !assertion.sourceDocumentId.trim() || !assertion.sourceQuote.trim()) issues.push('assertion_missing_source:' + assertion.id);
  }
  for (const finding of run.findings) {
    if (findingIds.has(finding.id)) issues.push('duplicate_finding:' + finding.id);
    findingIds.add(finding.id);
    const [leftId, rightId] = finding.assertionIds;
    const left = assertionById.get(leftId);
    const right = assertionById.get(rightId);
    if (!left || !right) issues.push('finding_unknown_assertion:' + finding.id);
    else {
      if (left.sourceDocumentId === right.sourceDocumentId) issues.push('finding_same_document:' + finding.id);
      const expectedTargets = [
        { kind: left.targetKind, id: left.targetId },
        { kind: right.targetKind, id: right.targetId },
      ];
      if (JSON.stringify(finding.targetRefs) !== JSON.stringify(expectedTargets)) issues.push('finding_target_mismatch:' + finding.id);
      if (JSON.stringify(finding.documentIds) !== JSON.stringify([left.sourceDocumentId, right.sourceDocumentId])) issues.push('finding_document_mismatch:' + finding.id);
    }
    if (finding.requiresReview !== true) issues.push('finding_must_require_review:' + finding.id);
  }
  const resolutionIds = new Set<string>();
  const latestResolution = new Map<string, ConsistencyResolution>();
  for (const resolution of run.resolutions) {
    if (resolutionIds.has(resolution.id)) issues.push('duplicate_resolution:' + resolution.id);
    resolutionIds.add(resolution.id);
    if (!findingIds.has(resolution.findingId)) issues.push('resolution_unknown_finding:' + resolution.id);
    if (!resolution.rationale.trim() || !resolution.actor.id.trim() || !resolution.actor.name.trim()) {
      issues.push('resolution_missing_attribution:' + resolution.id);
    }
    if (resolution.actor.kind === 'model' && (!resolution.actor.provider || !resolution.actor.model)) {
      issues.push('resolution_missing_model_identity:' + resolution.id);
    }
    const current = latestResolution.get(resolution.findingId);
    if (!current || Date.parse(resolution.resolvedAt) >= Date.parse(current.resolvedAt)) latestResolution.set(resolution.findingId, resolution);
  }
  if (run.status === 'reviewed' && run.findings.some((finding) =>
    latestResolution.get(finding.id)?.decision === undefined || latestResolution.get(finding.id)?.decision === 'unresolved')) {
    issues.push('reviewed_with_unresolved_findings');
  }
  if (run.assertions.length > 0 && run.sourceAuditRevisions.length === 0) issues.push('missing_source_audit_revisions');
  return issues;
}

/** Include structured Claim metrics where there is one unambiguous subject entity. */
export function consistencyAssertionsFromLedgers(
  ledgers: readonly AuditLedger[],
  sourceLineageByDocument: Record<string, string[]> = {},
): ConsistencyAssertion[] {
  const assertions: ConsistencyAssertion[] = [];
  for (const ledger of ledgers) {
    assertions.push(...consistencyAssertionsFromLedger(ledger, sourceLineageByDocument));
    for (const claim of ledger.claims) {
      if (claim.entities.length !== 1 || !claim.metrics?.length) continue;
      for (const [index, metric] of claim.metrics.entries()) {
        assertions.push({
          id: claim.id + ':metric:' + index,
          targetKind: 'claim',
          targetId: claim.id,
          subject: claim.entities[0],
          predicate: metric.name,
          object: String(metric.value) + (metric.unit ? ' ' + metric.unit : ''),
          sourceAuditId: ledger.auditId,
          sourceDocumentId: claim.document.documentId,
          sourceQuote: claim.location.quote,
          value: metric.value,
          ...(metric.unit ? { unit: metric.unit } : {}),
          ...(metric.period ? { period: metric.period } : {}),
          ...(metric.scope ? { scope: metric.scope } : {}),
          ...(() => {
            const lineage = lineageForPassages(
              ledger,
              ledger.evidenceLinks.filter((link) => link.claimId === claim.id && link.relation !== 'irrelevant')
                .map((link) => link.evidencePassageId),
            );
            return { sourceLineageIds: lineage.sourceLineageIds, independenceStatus: lineage.status };
          })(),
        });
      }
    }
  }
  return assertions;
}
