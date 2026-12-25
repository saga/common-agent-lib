import { computeTrustSourceSnapshotHash } from './trust-sources.js';
import { validateWorkExecutions } from './workers.js';
import type { FactCheckWorkExecution, FactCheckWorkPlan } from './workers.js';
import { computeChallengeSampleValue, validateChallengeQuestionTree } from './challenger.js';
import type { ChallengeAssessment, ChallengerSelection } from './challenger.js';
import type { TrustSourceSnapshot } from './trust-sources.js';
import { calculateNumericOperation } from './index.js';
import type {
  Claim, ClaimEvidenceLink, EvidencePassage, EvidenceSource, EvidenceRelation,
  NumericCheck, VerificationAssessment, CredibilityRating, EntityIdentityAssessment,
} from './index.js';

export type AuditBlockKind = 'paragraph' | 'table' | 'figure' | 'footnote' | 'heading' | 'reference' | 'other';
export type BlockDisposition = 'claim' | 'excluded' | 'unreadable';
export type ResearchStatus =
  | 'not_started' | 'in_progress' | 'completed' | 'blocked_access'
  | 'no_relevant_evidence' | 'conflicting_evidence';
export type CitationResolution = 'resolved' | 'redirected' | 'dead' | 'not_found' | 'not_attempted';
export type CitationIdentity = 'exact_match' | 'metadata_mismatch' | 'wrong_work' | 'unknown';
export type CitationAccess =
  | 'full_text' | 'official_record' | 'abstract_only' | 'snippet_only'
  | 'blocked' | 'paywalled' | 'not_attempted';
export type CitationIntegrity = 'current' | 'corrected' | 'superseded' | 'retracted' | 'unknown';
export type CitationLocator = 'located' | 'mismatch' | 'unavailable' | 'not_applicable';
export type CitationSupport =
  | 'supports' | 'contradicts' | 'qualifies' | 'irrelevant' | 'unresolved' | 'not_assessed';

export interface AuditArtifactReference {
  id: string;
  role: 'original_document' | 'normalized_text' | 'parser_source_map' | 'source_capture' | 'extraction_snapshot' | 'graph_snapshot' | 'worker_output' | 'report';
  uri: string;
  contentHash: string;
  capturedAt: string;
  mediaType?: string;
  storageProvider?: string;
  versionId?: string;
}
export type AuditInputMode = 'document' | 'standalone_claim' | 'comparative_decision';

export interface AuditDocumentSnapshot {
  /** Defaults to document for ledgers created before input modes were introduced. */
  inputMode?: AuditInputMode;
  document: Claim['document'];
  contentHash: string;
  capturedAt: string;
  parser?: string;
  parserVersion?: string;
  sourceRevision?: string;
  /** Immutable stored copy of the exact input revision. */
  artifactId?: string;
}
export interface AuditDocumentBlock {
  id: string;
  kind: AuditBlockKind;
  locator: string;
  textHash?: string;
  disposition: BlockDisposition;
  claimIds: string[];
  exclusionReason?: string;
  extractionWarning?: string;
  artifactId?: string;
}
export interface ClaimAuditRecord {
  claimId: string;
  blockIds: string[];
  status: ResearchStatus;
  statusReason?: string;
  counterEvidenceSearchRequired: boolean;
  counterEvidenceNotFeasibleReason?: string;
  /** Set by the host for material Claims that require a completed argument review. */
  reasoningReviewRequired?: boolean;
}
export type SearchIntent = 'support' | 'counter' | 'definition' | 'independent';
export interface AuditSearchRecord {
  id: string;
  claimIds: string[];
  query: string;
  surface: string;
  intent: SearchIntent;
  searchedAt: string;
  status: 'completed' | 'failed' | 'skipped';
  relationIds?: string[];
  trustSourceIds?: string[];
  assumptionIds?: string[];
  resultNote?: string;
  /** Source IDs returned by this search, including discovery leads not yet inspected. */
  resultSourceIds?: string[];
  /** Reasoning issues investigated by this search. */
  reasoningIssueIds?: string[];
}
export interface CitationAuditRecord {
  id: string;
  claimId: string;
  marker: string;
  sourceId?: string;
  resolution: CitationResolution;
  identity: CitationIdentity;
  access: CitationAccess;
  integrity: CitationIntegrity;
  locator: CitationLocator;
  support: CitationSupport;
  inspectedPassageIds: string[];
  note?: string;
}
export interface AuditNumericCheck extends NumericCheck {
  id: string;
  claimId: string;
}
export interface RelationAssertion {
  id: string;
  subject: string;
  predicate: string;
  object: string;
  sourceDocumentId: string;
  chunkId: string;
  claimIds: string[];
  sourceQuote: string;
  sourceLocation?: Record<string, string | number>;
  polarity?: 'affirmed' | 'negated';
  directional?: boolean;
  /** Domain assertion that this predicate has one value per subject/scope/time. */
  singleValued?: boolean;
  value?: number;
  unit?: string;
  validFrom?: string;
  validTo?: string;
  period?: string;
  scope?: string;
  contentHash?: string;
  extractionRunId?: string;
  taskId?: string;
  workerId?: string;
  extractionModel?: string;
  modelVersion?: string;
  promptVersion?: string;
  graphArtifactId?: string;
}
export interface RelationAuditRecord {
  relationAssertionId: string;
  status: ResearchStatus;
  statusReason?: string;
  independentSearchRequired?: boolean;
  counterSearchRequired?: boolean;
}
export interface RelationVerificationAssessment {
  id: string;
  relationAssertionId: string;
  verdict: Exclude<VerificationAssessment['verdict'], 'not_a_factual_claim'>;
  summary: string;
  reasoning: string;
  evidencePassageIds: string[];
  limitations: string[];
  checkedAt: string;
  confidence: VerificationAssessment['confidence'];
  actor: NonNullable<VerificationAssessment['actor']>;
  supersedesAssessmentId?: string;
}
export interface RelationEvidenceLink {
  id: string;
  relationAssertionId: string;
  evidencePassageId: string;
  relation: EvidenceRelation;
  rationale: string;
  directness: 'direct' | 'indirect';
}

export interface AuditAssumption {
  id: string;
  text: string;
  kind: 'axiom' | 'scope' | 'causal' | 'operational' | 'expert_judgment' | 'other';
  sourceClaimIds: string[];
  status: 'active' | 'rejected' | 'superseded';
  rationale?: string;
  introducedBy?: string;
}

/** Toulmin-style reconstruction of how one Claim is meant to follow from its grounds. */
export interface ClaimArgumentAnalysis {
  id: string;
  claimId: string;
  /** Inspected passages offered as grounds for this Claim. */
  groundsPassageIds: string[];
  /** The inference connecting the grounds to the Claim; null means it could not be reconstructed. */
  warrant: string | null;
  /** Evidence supporting the warrant itself, not merely repeating the Claim. */
  backingPassageIds: string[];
  /** Scope / probability / time qualifiers carried by the argument. */
  qualifier: string | null;
  /** Material exceptions or rebuttals considered by the author or reviewer. */
  rebuttals: string[];
  /** Other plausible explanations, especially for causal and comparative Claims. */
  alternativeExplanations: string[];
  /** References to the canonical AuditAssumption records. */
  assumptionIds: string[];
  completeness: 'complete' | 'partial' | 'not_applicable';
  limitations: string[];
  actor: NonNullable<VerificationAssessment['actor']>;
  assessedAt: string;
  supersedesAnalysisId?: string;
}

export type ReasoningIssueFamily =
  | 'conceptual' | 'inferential' | 'structural' | 'appeal' | 'evidence_selection';
export type ReasoningIssueKind =
  | 'equivocation' | 'straw_man'
  | 'hasty_generalization' | 'circular_reasoning' | 'false_cause' | 'weak_analogy'
  | 'slippery_slope' | 'false_dilemma' | 'missing_premise' | 'unsupported_warrant'
  | 'overstated_qualifier' | 'omitted_rebuttal'
  | 'appeal_to_authority' | 'appeal_to_emotion' | 'ad_hominem'
  | 'confirmation_bias' | 'cherry_picking' | 'survivorship_bias'
  | 'availability_heuristic' | 'anchoring' | 'other';

/** A review finding, not a verdict that the underlying factual Claim is false. */
export interface ReasoningIssue {
  id: string;
  claimId: string;
  argumentAnalysisId: string;
  family: ReasoningIssueFamily;
  kind: ReasoningIssueKind;
  status: 'suspected' | 'substantiated' | 'dismissed' | 'addressed';
  materiality: 'low' | 'medium' | 'high';
  description: string;
  rationale: string;
  evidencePassageIds: string[];
  searchIds: string[];
  recommendedChecks: string[];
  actor: NonNullable<VerificationAssessment['actor']>;
  assessedAt: string;
  supersedesIssueId?: string;
}

export interface AuditLedger {
  schemaVersion: 1;
  auditId: string;
  document: AuditDocumentSnapshot;
  blocks: AuditDocumentBlock[];
  claims: Claim[];
  claimRecords: ClaimAuditRecord[];
  searches: AuditSearchRecord[];
  sources: EvidenceSource[];
  passages: EvidencePassage[];
  evidenceLinks: ClaimEvidenceLink[];
  citations: CitationAuditRecord[];
  numericChecks: AuditNumericCheck[];
  /** Optional graph assertions extracted from source Claims; never treated as verified facts. */
  relationAssertions?: RelationAssertion[];
  /** Evidence links that support, contradict or qualify a specific graph relation. */
  relationEvidenceLinks?: RelationEvidenceLink[];
  relationAuditRecords?: RelationAuditRecord[];
  relationAssessments?: RelationVerificationAssessment[];
  credibilityRatings?: CredibilityRating[];
  entityIdentityAssessments?: EntityIdentityAssessment[];
  /** Exact approved trust-source metadata revisions used as evidence in this audit. */
  trustedSources?: TrustSourceSnapshot[];
  assumptions?: AuditAssumption[];
  /** Toulmin-style Claim-to-conclusion reconstruction; revisions are append-only. */
  argumentAnalyses?: ClaimArgumentAnalysis[];
  /** Potential reasoning failures are tracked separately from factual verdicts. */
  reasoningIssues?: ReasoningIssue[];
  challengeSelection?: ChallengerSelection;
  challenges?: ChallengeAssessment[];
  artifacts?: AuditArtifactReference[];
  workPlan?: FactCheckWorkPlan;
  workExecutions?: FactCheckWorkExecution[];
  assessments: VerificationAssessment[];
  status: 'partial' | 'completed';
  createdAt: string;
  completedAt?: string;
}

export type AuditIssueCode =
  | 'duplicate_id' | 'missing_document_hash' | 'missing_block_coverage'
  | 'claim_block_mismatch' | 'unknown_claim' | 'unknown_block'
  | 'invalid_input_mode' | 'trust_source_snapshot_invalid' | 'trust_source_reference_missing'
  | 'challenge_selection_invalid' | 'challenge_target_mismatch' | 'challenge_missing_assessment'
  | 'challenge_assessment_invalid' | 'challenge_search_missing' | 'challenge_evidence_missing'
  | 'completed_audit_has_open_challenges' | 'assumption_invalid'
  | 'argument_analysis_unknown_claim' | 'argument_analysis_invalid'
  | 'argument_analysis_unknown_passage' | 'argument_analysis_passage_not_linked'
  | 'argument_analysis_unknown_assumption' | 'argument_analysis_invalid_supersedes'
  | 'reasoning_issue_unknown_claim' | 'reasoning_issue_unknown_analysis'
  | 'reasoning_issue_invalid' | 'reasoning_issue_unknown_passage'
  | 'reasoning_issue_passage_not_linked' | 'reasoning_issue_unknown_search'
  | 'reasoning_issue_search_not_linked' | 'reasoning_review_missing' | 'reasoning_review_incomplete'
  | 'missing_exclusion_reason' | 'unreadable_without_warning'
  | 'missing_claim_record' | 'duplicate_claim_record' | 'completed_without_assessment'
  | 'invalid_no_evidence_verdict' | 'missing_counter_search' | 'unknown_search_claim'
  | 'unknown_source' | 'unknown_passage' | 'passage_source_mismatch'
  | 'evidence_link_without_claim' | 'citation_marker_unchecked'
  | 'citation_source_missing' | 'citation_source_unknown' | 'citation_access_overstated'
  | 'citation_identity_unresolved' | 'citation_locator_unverified' | 'citation_passage_source_mismatch'
  | 'citation_support_without_passage' | 'numeric_check_without_claim'
  | 'numeric_check_missing_inputs' | 'numeric_check_invalid' | 'numeric_check_result_mismatch'
  | 'completed_audit_has_open_claims' | 'completed_audit_has_open_relations' | 'completed_audit_missing_timestamp' | 'completed_audit_has_unreadable_blocks'
  | 'missing_block_locator' | 'missing_claim_source_text' | 'no_evidence_without_search'
  | 'assessment_unknown_claim' | 'assessment_unknown_passage' | 'assessment_passage_not_linked' | 'assessment_without_evidence'
  | 'assessment_verdict_evidence_mismatch' | 'assessment_conflict_unresolved'
  | 'conflicting_evidence_missing_both_sides'
  | 'relation_assertion_missing_endpoint' | 'relation_assertion_missing_claim' | 'relation_assertion_missing_provenance'
  | 'relation_assertion_unknown_claim' | 'relation_assertion_source_mismatch'
  | 'relation_assertion_quote_mismatch' | 'relation_evidence_unknown_assertion'
  | 'relation_evidence_unknown_passage' | 'relation_missing_audit_record' | 'relation_missing_assessment'
  | 'relation_assessment_unknown_assertion' | 'relation_assessment_unknown_passage'
  | 'relation_assessment_passage_not_linked' | 'relation_assessment_missing_actor'
  | 'relation_audit_unknown_assertion' | 'duplicate_relation_audit_record' | 'relation_no_evidence_without_search'
  | 'relation_assessment_without_evidence' | 'relation_assessment_verdict_evidence_mismatch'
  | 'credibility_unknown_claim' | 'credibility_missing_dimension' | 'credibility_invalid_level'
  | 'credibility_unknown_passage' | 'credibility_missing_actor' | 'credibility_missing_rationale'
  | 'credibility_invalid_dimensions' | 'credibility_missing_evidence'
  | 'evidence_passage_locator_missing' | 'numeric_calculation_mismatch'
  | 'used_source_snapshot_missing' | 'search_source_link_invalid' | 'source_lineage_invalid'
  | 'entity_identity_missing_actor' | 'entity_identity_missing_source' | 'entity_identity_unknown_passage'
  | 'assessment_missing_actor' | 'work_execution_invalid' | 'worker_output_artifact_missing' | 'unknown_artifact' | 'document_artifact_hash_mismatch'
  | 'source_artifact_hash_mismatch' | 'completed_audit_missing_original_artifact';

export interface AuditValidationIssue {
  code: AuditIssueCode;
  message: string;
  entityId?: string;
  path?: string;
}
export interface AuditValidationResult {
  valid: boolean;
  issues: AuditValidationIssue[];
  summary: {
    blocks: number;
    claims: number;
    completedClaims: number;
    openClaims: number;
    sources: number;
    inspectedPassages: number;
    evidenceLinks: number;
  };
}

/**
 * Deterministic structural and completeness checks for an Agent-produced audit.
 * This validates traceability and workflow integrity; it does not decide whether
 * the underlying claims are true.
 */
export function validateAuditLedger(ledger: AuditLedger): AuditValidationResult {
  const issues: AuditValidationIssue[] = [];
  const issue = (code: AuditIssueCode, message: string, entityId?: string, path?: string) =>
    issues.push({ code, message, ...(entityId ? { entityId } : {}), ...(path ? { path } : {}) });

  if (!ledger.document.contentHash.trim()) issue('missing_document_hash', 'Frozen input content hash is required.', ledger.auditId, 'document.contentHash');
  if (ledger.document.inputMode !== undefined && !['document', 'standalone_claim', 'comparative_decision'].includes(ledger.document.inputMode)) {
    issue('invalid_input_mode', 'Unknown audit input mode.', ledger.auditId, 'document.inputMode');
  }

  const unique = (items: Array<{ id: string }>, path: string) => {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) issue('duplicate_id', 'ID must be unique within ' + path + '.', item.id, path);
      seen.add(item.id);
    }
  };
  unique(ledger.blocks, 'blocks');
  unique(ledger.artifacts ?? [], 'artifacts');
  unique(ledger.claims, 'claims');
  unique(ledger.searches, 'searches');
  unique(ledger.sources, 'sources');
  unique(ledger.passages, 'passages');
  unique(ledger.citations, 'citations');
  unique(ledger.numericChecks, 'numericChecks');
  unique(ledger.assessments, 'assessments');
  unique(ledger.relationAssertions ?? [], 'relationAssertions');
  unique(ledger.relationEvidenceLinks ?? [], 'relationEvidenceLinks');
  unique(ledger.relationAssessments ?? [], 'relationAssessments');
  unique(ledger.credibilityRatings ?? [], 'credibilityRatings');
  unique(ledger.entityIdentityAssessments ?? [], 'entityIdentityAssessments');
  unique(ledger.assumptions ?? [], 'assumptions');
  unique(ledger.argumentAnalyses ?? [], 'argumentAnalyses');
  unique(ledger.reasoningIssues ?? [], 'reasoningIssues');
  unique(ledger.challenges ?? [], 'challenges');

  const artifactById = new Map((ledger.artifacts ?? []).map((x) => [x.id, x]));
  const trustedSourceByRevision = new Map((ledger.trustedSources ?? []).map((x) => [x.id + ':' + x.reviewRevision, x]));
  if (ledger.document.artifactId) {
    const artifact = artifactById.get(ledger.document.artifactId);
    if (!artifact) issue('unknown_artifact', 'Document snapshot refers to an unknown stored artifact.', ledger.auditId, 'document.artifactId');
    else if (artifact.contentHash !== ledger.document.contentHash) issue('document_artifact_hash_mismatch', 'Original document artifact hash differs from the frozen document hash.', ledger.auditId, 'document.artifactId');
  }
  if (ledger.status === 'completed' && !ledger.document.artifactId) {
    issue('completed_audit_missing_original_artifact', 'A completed audit must retain an immutable artifact reference to the original document.', ledger.auditId, 'document.artifactId');
  }
  for (const block of ledger.blocks) {
    if (block.artifactId && !artifactById.has(block.artifactId)) issue('unknown_artifact', 'Document block refers to an unknown stored artifact.', block.id, 'blocks.artifactId');
  }
  for (const snapshot of ledger.trustedSources ?? []) {
    const validLevel = ['unquestionable', 'very_high', 'reference'].includes(snapshot.trustLevel);
    if (snapshot.reviewStatus !== 'approved' || snapshot.reviewerKind !== 'human' || !validLevel || !snapshot.reviewedBy.trim()
      || !Number.isSafeInteger(snapshot.reviewRevision) || snapshot.reviewRevision < 1
      || !/^sha256:[a-f0-9]{64}$/.test(snapshot.contentHash)
      || !/^sha256:[a-f0-9]{64}$/.test(snapshot.metadataHash)
      || snapshot.metadataHash !== computeTrustSourceSnapshotHash(snapshot)) {
      issue('trust_source_snapshot_invalid', 'Trust source snapshot must pin approved human review, a valid trust level, revision and hashes.', snapshot.id, 'trustedSources');
    }
  }
  for (const source of ledger.sources) {
    if (source.trustSourceRef) {
      const snapshot = trustedSourceByRevision.get(source.trustSourceRef.id + ':' + source.trustSourceRef.reviewRevision);
      const capture = source.artifactId ? artifactById.get(source.artifactId) : undefined;
      if (!snapshot || snapshot.contentHash !== source.trustSourceRef.contentHash
        || snapshot.metadataHash !== source.trustSourceRef.metadataHash
        || source.contentHash !== source.trustSourceRef.contentHash
        || !capture || capture.role !== 'source_capture' || capture.contentHash !== source.trustSourceRef.contentHash) {
        issue('trust_source_reference_missing', 'Evidence source must match an approved, immutable trust-source snapshot.', source.id, 'sources.trustSourceRef');
      }
    }
    if (source.artifactId) {
      const artifact = artifactById.get(source.artifactId);
      if (!artifact) issue('unknown_artifact', 'Evidence source refers to an unknown stored artifact.', source.id, 'sources.artifactId');
      else if (source.contentHash && artifact.contentHash !== source.contentHash) issue('source_artifact_hash_mismatch', 'Evidence source artifact hash differs from the source content hash.', source.id, 'sources.artifactId');
    }
    if (source.lineageStatus === 'verified_independent' && source.derivedFrom.length > 0) {
      issue('source_lineage_invalid', 'A source marked verified_independent cannot also declare upstream dependencies.', source.id, 'sources.lineageStatus');
    }
    if (source.lineageStatus === 'known_dependent' && source.derivedFrom.length === 0) {
      issue('source_lineage_invalid', 'A source marked known_dependent must identify at least one upstream source.', source.id, 'sources.derivedFrom');
    }
    if (source.lineageStatus === 'unknown' && source.derivedFrom.length > 0) {
      issue('source_lineage_invalid', 'A source with known upstream dependencies must be marked known_dependent.', source.id, 'sources.lineageStatus');
    }
    for (const searchId of source.discoveredBySearchIds ?? []) {
      const search = ledger.searches.find((item) => item.id === searchId);
      if (!search || !search.resultSourceIds?.includes(source.id)) {
        issue('search_source_link_invalid', 'Source discovery must be recorded in both the search result and source provenance.', source.id, 'sources.discoveredBySearchIds');
      }
    }
  }

  const claimIds = new Set(ledger.claims.map((x) => x.id));
  const blockIds = new Set(ledger.blocks.map((x) => x.id));
  const sourceById = new Map(ledger.sources.map((x) => [x.id, x]));
  const passageById = new Map(ledger.passages.map((x) => [x.id, x]));

  for (const assumption of ledger.assumptions ?? []) {
    if (!assumption.id.trim() || !assumption.text.trim()
      || !['axiom', 'scope', 'causal', 'operational', 'expert_judgment', 'other'].includes(assumption.kind)
      || !['active', 'rejected', 'superseded'].includes(assumption.status)) {
      issue('assumption_invalid', 'Assumption requires an ID, text, valid kind and status.', assumption.id, 'assumptions');
    }
    for (const claimId of assumption.sourceClaimIds) {
      if (!claimIds.has(claimId)) issue('assumption_invalid', 'Assumption source reference must resolve to a Claim.', assumption.id, 'assumptions.sourceClaimIds');
    }
  }

  const argumentAnalysisById = new Map<string, ClaimArgumentAnalysis>();
  const latestArgumentAnalysisByClaim = new Map<string, ClaimArgumentAnalysis>();
  for (const analysis of ledger.argumentAnalyses ?? []) {
    argumentAnalysisById.set(analysis.id, analysis);
    const current = latestArgumentAnalysisByClaim.get(analysis.claimId);
    if (!current || Date.parse(analysis.assessedAt) >= Date.parse(current.assessedAt)) {
      latestArgumentAnalysisByClaim.set(analysis.claimId, analysis);
    }
    if (!claimIds.has(analysis.claimId)) {
      issue('argument_analysis_unknown_claim', 'Argument analysis refers to an unknown Claim.', analysis.id, 'argumentAnalyses.claimId');
    }
    if (!['complete', 'partial', 'not_applicable'].includes(analysis.completeness)
      || !analysis.assessedAt.trim() || !Number.isFinite(Date.parse(analysis.assessedAt))
      || !analysis.actor?.id?.trim() || !analysis.actor?.name?.trim()
      || (analysis.actor.kind === 'model' && (!analysis.actor.provider || !analysis.actor.model))) {
      issue('argument_analysis_invalid', 'Argument analysis requires a valid completeness state, timestamp and attributable assessor.', analysis.id, 'argumentAnalyses');
    }
    if (analysis.completeness === 'complete' && (!analysis.warrant?.trim() || analysis.groundsPassageIds.length === 0)) {
      issue('argument_analysis_invalid', 'A complete argument reconstruction requires a warrant and at least one inspected ground.', analysis.id, 'argumentAnalyses');
    }
    for (const passageId of [...analysis.groundsPassageIds, ...analysis.backingPassageIds]) {
      if (!passageById.has(passageId)) {
        issue('argument_analysis_unknown_passage', 'Argument analysis refers to an unknown inspected passage.', passageId, 'argumentAnalyses');
      } else if (!ledger.evidenceLinks.some((link) => link.claimId === analysis.claimId
        && link.evidencePassageId === passageId && link.relation !== 'irrelevant')) {
        issue('argument_analysis_passage_not_linked', 'Argument grounds and backing must be linked to the same Claim in the Evidence Ledger.', analysis.id, 'argumentAnalyses');
      }
    }
    for (const assumptionId of analysis.assumptionIds) {
      const assumption = (ledger.assumptions ?? []).find((item) => item.id === assumptionId);
      if (!assumption || !assumption.sourceClaimIds.includes(analysis.claimId)) {
        issue('argument_analysis_unknown_assumption', 'Argument analysis must reference an existing assumption associated with the same Claim.', assumptionId, 'argumentAnalyses.assumptionIds');
      }
    }
  }
  for (const analysis of ledger.argumentAnalyses ?? []) {
    if (analysis.supersedesAnalysisId) {
      const prior = argumentAnalysisById.get(analysis.supersedesAnalysisId);
      if (!prior || prior.claimId !== analysis.claimId || prior.id === analysis.id) {
        issue('argument_analysis_invalid_supersedes', 'A superseded argument analysis must refer to an earlier analysis of the same Claim.', analysis.id, 'argumentAnalyses.supersedesAnalysisId');
      }
    }
  }

  const reasoningIssueById = new Map((ledger.reasoningIssues ?? []).map((item) => [item.id, item]));
  const reasoningFamilies = ['conceptual', 'inferential', 'structural', 'appeal', 'evidence_selection'];
  const reasoningKinds = [
    'equivocation', 'straw_man', 'hasty_generalization', 'circular_reasoning', 'false_cause', 'weak_analogy',
    'slippery_slope', 'false_dilemma', 'missing_premise', 'unsupported_warrant', 'overstated_qualifier',
    'omitted_rebuttal', 'appeal_to_authority', 'appeal_to_emotion', 'ad_hominem', 'confirmation_bias',
    'cherry_picking', 'survivorship_bias', 'availability_heuristic', 'anchoring', 'other',
  ];
  const reasoningStatuses = ['suspected', 'substantiated', 'dismissed', 'addressed'];
  const expectedReasoningFamily: Partial<Record<ReasoningIssueKind, ReasoningIssueFamily>> = {
    equivocation: 'conceptual',
    straw_man: 'conceptual',
    hasty_generalization: 'inferential',
    circular_reasoning: 'inferential',
    false_cause: 'inferential',
    weak_analogy: 'inferential',
    missing_premise: 'inferential',
    unsupported_warrant: 'inferential',
    slippery_slope: 'structural',
    false_dilemma: 'structural',
    overstated_qualifier: 'structural',
    omitted_rebuttal: 'structural',
    appeal_to_authority: 'appeal',
    appeal_to_emotion: 'appeal',
    ad_hominem: 'appeal',
    confirmation_bias: 'evidence_selection',
    cherry_picking: 'evidence_selection',
    survivorship_bias: 'evidence_selection',
    availability_heuristic: 'evidence_selection',
    anchoring: 'evidence_selection',
  };
  for (const finding of ledger.reasoningIssues ?? []) {
    const analysis = argumentAnalysisById.get(finding.argumentAnalysisId);
    if (!claimIds.has(finding.claimId)) {
      issue('reasoning_issue_unknown_claim', 'Reasoning issue refers to an unknown Claim.', finding.id, 'reasoningIssues.claimId');
    }
    if (!analysis || analysis.claimId !== finding.claimId) {
      issue('reasoning_issue_unknown_analysis', 'Reasoning issue must refer to an argument analysis of the same Claim.', finding.id, 'reasoningIssues.argumentAnalysisId');
    }
    if (!reasoningFamilies.includes(finding.family) || !reasoningKinds.includes(finding.kind)
      || !reasoningStatuses.includes(finding.status)
      || !['low', 'medium', 'high'].includes(finding.materiality)
      || !finding.description.trim() || !finding.rationale.trim()
      || !finding.assessedAt.trim() || !Number.isFinite(Date.parse(finding.assessedAt))
      || !finding.actor?.id?.trim() || !finding.actor?.name?.trim()
      || (finding.actor.kind === 'model' && (!finding.actor.provider || !finding.actor.model))) {
      issue('reasoning_issue_invalid', 'Reasoning issue requires a valid type, status, materiality, rationale, timestamp and assessor.', finding.id, 'reasoningIssues');
    }
    const expectedFamily = expectedReasoningFamily[finding.kind];
    if (expectedFamily && finding.family !== expectedFamily) {
      issue('reasoning_issue_invalid', 'Reasoning issue family does not match its canonical issue type.', finding.id, 'reasoningIssues.family');
    }
    if (finding.status === 'suspected' && finding.recommendedChecks.length === 0) {
      issue('reasoning_issue_invalid', 'A suspected reasoning issue must identify concrete checks that could confirm or dismiss it.', finding.id, 'reasoningIssues.recommendedChecks');
    }
    for (const passageId of finding.evidencePassageIds) {
      if (!passageById.has(passageId)) {
        issue('reasoning_issue_unknown_passage', 'Reasoning issue refers to an unknown inspected passage.', passageId, 'reasoningIssues.evidencePassageIds');
      } else if (!ledger.evidenceLinks.some((link) => link.claimId === finding.claimId
        && link.evidencePassageId === passageId && link.relation !== 'irrelevant')) {
        issue('reasoning_issue_passage_not_linked', 'Reasoning issue evidence must be linked to the same Claim.', finding.id, 'reasoningIssues.evidencePassageIds');
      }
    }
    for (const searchId of finding.searchIds) {
      const search = ledger.searches.find((item) => item.id === searchId);
      if (!search || search.status !== 'completed') {
        issue('reasoning_issue_unknown_search', 'Reasoning issue may reference only a completed search record.', finding.id, 'reasoningIssues.searchIds');
      } else if (!search.claimIds.includes(finding.claimId) || !search.reasoningIssueIds?.includes(finding.id)) {
        issue('reasoning_issue_search_not_linked', 'Search must link back to both the Claim and this reasoning issue.', finding.id, 'reasoningIssues.searchIds');
      }
    }
    if (finding.supersedesIssueId) {
      const prior = reasoningIssueById.get(finding.supersedesIssueId);
      if (!prior || prior.claimId !== finding.claimId || prior.id === finding.id) {
        issue('reasoning_issue_invalid', 'A superseded reasoning issue must refer to an earlier issue for the same Claim.', finding.id, 'reasoningIssues.supersedesIssueId');
      }
    }
  }
  for (const search of ledger.searches) {
    for (const issueId of search.reasoningIssueIds ?? []) {
      const finding = reasoningIssueById.get(issueId);
      if (!finding || !search.claimIds.includes(finding.claimId) || !finding.searchIds.includes(search.id)) {
        issue('reasoning_issue_search_not_linked', 'Search-to-reasoning-issue references must be bidirectional and include the owning Claim.', search.id, 'searches.reasoningIssueIds');
      }
    }
  }
  for (const record of ledger.claimRecords) {
    if (ledger.status !== 'completed' || record.reasoningReviewRequired !== true) continue;
    const analysis = latestArgumentAnalysisByClaim.get(record.claimId);
    if (!analysis) {
      issue('reasoning_review_missing', 'This Claim requires an argument review before the audit can be completed.', record.claimId, 'claimRecords.reasoningReviewRequired');
    } else if (!['complete', 'not_applicable'].includes(analysis.completeness)) {
      issue('reasoning_review_incomplete', 'Required argument review is still partial; complete it or explicitly mark the argument not applicable.', record.claimId, 'argumentAnalyses.completeness');
    }
  }

  const recordByClaim = new Map<string, ClaimAuditRecord>();
  const assessmentByClaim = new Map<string, VerificationAssessment>();
  for (const assessment of ledger.assessments) {
    const current = assessmentByClaim.get(assessment.claimId);
    if (!current || Date.parse(assessment.checkedAt) >= Date.parse(current.checkedAt)) assessmentByClaim.set(assessment.claimId, assessment);
  }

  for (const block of ledger.blocks) {
    if (block.disposition === 'excluded' && !block.exclusionReason?.trim()) {
      issue('missing_exclusion_reason', 'Excluded content requires an explicit reason.', block.id, 'blocks.exclusionReason');
    }
    if (block.disposition === 'unreadable' && !block.extractionWarning?.trim()) {
      issue('unreadable_without_warning', 'Unreadable content requires an extraction warning.', block.id, 'blocks.extractionWarning');
    }
    if (block.disposition === 'claim' && block.claimIds.length === 0) {
      issue('missing_block_coverage', 'A claim-bearing block must link to at least one Claim.', block.id, 'blocks.claimIds');
    }
    for (const claimId of block.claimIds) {
      if (!claimIds.has(claimId)) issue('unknown_claim', 'Block refers to an unknown Claim.', claimId, 'blocks.claimIds');
    }
  }

  for (const claim of ledger.claims) {
    const linkedBlocks = ledger.blocks.filter((x) => x.claimIds.includes(claim.id));
    if (linkedBlocks.length === 0) issue('missing_block_coverage', 'Claim is not mapped to an original document block.', claim.id, 'claims');
    for (const marker of claim.citationMarkers) {
      if (!ledger.citations.some((x) => x.claimId === claim.id && x.marker === marker)) {
        issue('citation_marker_unchecked', 'Every citation marker on a Claim requires an explicit citation audit result.', claim.id, 'citations');
      }
    }
  }
  for (const block of ledger.blocks) {
    for (const claimId of block.claimIds) {
      const claim = ledger.claims.find((x) => x.id === claimId);
      if (claim && !ledger.claimRecords.some((x) => x.claimId === claimId && x.blockIds.includes(block.id))) {
        issue('claim_block_mismatch', 'Claim and block mapping must be represented in the Claim audit record.', claimId, 'claimRecords.blockIds');
      }
    }
  }

  for (const record of ledger.claimRecords) {
    if (!claimIds.has(record.claimId)) issue('unknown_claim', 'Claim audit record refers to an unknown Claim.', record.claimId, 'claimRecords');
    if (recordByClaim.has(record.claimId)) issue('duplicate_claim_record', 'Only one current audit record is allowed per Claim.', record.claimId, 'claimRecords');
    recordByClaim.set(record.claimId, record);
    for (const blockId of record.blockIds) {
      if (!blockIds.has(blockId)) issue('unknown_block', 'Claim audit record refers to an unknown block.', blockId, 'claimRecords.blockIds');
      else if (!ledger.blocks.find((x) => x.id === blockId)?.claimIds.includes(record.claimId)) issue('claim_block_mismatch', 'Claim audit record includes a block that does not link back to the Claim.', record.claimId, 'claimRecords.blockIds');
    }
    const assessment = assessmentByClaim.get(record.claimId);
    if (['completed', 'no_relevant_evidence', 'conflicting_evidence'].includes(record.status) && !assessment) {
      issue('completed_without_assessment', 'Terminal Claim status requires a VerificationAssessment.', record.claimId, 'claimRecords.status');
    }
    if (record.status === 'no_relevant_evidence' && assessment?.verdict !== 'unverifiable') {
      issue('invalid_no_evidence_verdict', 'No relevant evidence must not be represented as contradicted or supported.', record.claimId, 'assessments.verdict');
    }
    if (record.status === 'no_relevant_evidence') {
      const searched = ledger.searches.some((x) => x.claimIds.includes(record.claimId)
        && ['support', 'counter', 'independent'].includes(x.intent) && x.status === 'completed');
      if (!searched) issue('no_evidence_without_search', 'No-evidence Claim status requires a completed support or counter search.', record.claimId, 'searches');
    }
    const priority = ledger.claims.find((x) => x.id === record.claimId)?.priority;
    if ((record.counterEvidenceSearchRequired || priority === 'critical' || priority === 'high')
      && !record.counterEvidenceNotFeasibleReason?.trim()) {
      const searched = ledger.searches.some((x) => x.claimIds.includes(record.claimId) && x.intent === 'counter' && x.status === 'completed');
      if (!searched) {
        issue('missing_counter_search', 'High-priority or explicitly flagged Claim requires a completed counter-evidence search or a reason it was infeasible.', record.claimId, 'searches');
      }
    }
  }
  for (const claim of ledger.claims) {
    if (!recordByClaim.has(claim.id)) issue('missing_claim_record', 'Every extracted Claim requires a research status record.', claim.id, 'claimRecords');
  }

  for (const assertion of ledger.relationAssertions ?? []) {
    if (!assertion.subject.trim() || !assertion.predicate.trim() || !assertion.object.trim()) {
      issue('relation_assertion_missing_endpoint', 'Relation assertion requires subject, predicate and object.', assertion.id, 'relationAssertions');
    }
    if (!assertion.sourceDocumentId.trim() || !assertion.chunkId.trim() || !assertion.sourceQuote.trim()) {
      issue('relation_assertion_missing_provenance', 'Relation assertion requires source document, chunk and exact source quote.', assertion.id, 'relationAssertions');
    }
    if (assertion.graphArtifactId && !(ledger.artifacts ?? []).some((x) => x.id === assertion.graphArtifactId && x.role === 'graph_snapshot')) issue('unknown_artifact', 'Relation assertion graph snapshot reference is missing or has the wrong artifact role.', assertion.id, 'relationAssertions.graphArtifactId');
    if (assertion.claimIds.length === 0) {
      issue('relation_assertion_missing_claim', 'Relation assertion must map to at least one original Claim.', assertion.id, 'relationAssertions.claimIds');
    }
    if (assertion.sourceDocumentId !== ledger.document.document.documentId) {
      issue('relation_assertion_source_mismatch', 'Relation assertion source document differs from its Claim source document.', assertion.id, 'relationAssertions.sourceDocumentId');
    }
    for (const claimId of assertion.claimIds) {
      const claim = ledger.claims.find((item) => item.id === claimId);
      if (!claim) {
        issue('relation_assertion_unknown_claim', 'Relation assertion refers to an unknown Claim.', assertion.id, 'relationAssertions.claimIds');
        continue;
      }
      if (assertion.sourceQuote.trim()
        && !claim.text.includes(assertion.sourceQuote)
        && !claim.location.quote.includes(assertion.sourceQuote)) {
        issue('relation_assertion_quote_mismatch', 'Relation assertion quote must be traceable to the original Claim text or source quote.', assertion.id, 'relationAssertions.sourceQuote');
      }
    }
  }

  if (ledger.workPlan) {
    for (const validationIssue of validateWorkExecutions(ledger.workPlan, ledger.workExecutions ?? [])) {
      issue('work_execution_invalid', validationIssue, ledger.auditId, 'workExecutions');
    }
    for (const execution of ledger.workExecutions ?? []) {
      if (execution.status !== 'completed') continue;
      for (const output of execution.outputRefs) {
        const artifact = artifactById.get(output.id);
        if (!artifact || artifact.contentHash !== output.contentHash) {
          issue('worker_output_artifact_missing', 'Completed worker output must be persisted as an immutable artifact with a matching hash.', execution.workItemId, 'workExecutions.outputRefs');
        }
      }
    }
  } else if ((ledger.workExecutions ?? []).length > 0) {
    issue('work_execution_invalid', 'Worker executions require their immutable work plan.', ledger.auditId, 'workPlan');
  }

  for (const entity of ledger.entityIdentityAssessments ?? []) {
    if (!entity.actor.id.trim() || !entity.actor.name.trim()
      || (entity.actor.kind === 'model' && (!entity.actor.provider || !entity.actor.model))) {
      issue('entity_identity_missing_actor', 'Entity resolution must identify its human, agent, model or rule.', entity.id, 'entityIdentityAssessments.actor');
    }
    if (!entity.rationale.trim() || entity.sourceMentionRefs.length === 0 || !artifactById.has(entity.graphArtifactId)) {
      issue('entity_identity_missing_source', 'Entity resolution requires a rationale and source mention references.', entity.id, 'entityIdentityAssessments');
    }
    for (const passageId of entity.evidencePassageIds) {
      if (!passageById.has(passageId)) issue('entity_identity_unknown_passage', 'Entity identity assessment refers to an unknown evidence passage.', entity.id, 'entityIdentityAssessments.evidencePassageIds');
    }
  }

  const credibilityLevels = ['very_high', 'high', 'moderate', 'low', 'insufficient'];
  const requiredCredibilityDimensions = [
    'sourceQuality', 'evidenceDirectness', 'independence',
    'consistency', 'temporalRelevance', 'scopeMatch',
  ] as const;
  for (const rating of ledger.credibilityRatings ?? []) {
    if (!credibilityLevels.includes(rating.level)) {
      issue('credibility_invalid_level', 'Unknown overall credibility level.', rating.id, 'credibilityRatings.level');
    }
    if (rating.targetKind === 'claim' && !claimIds.has(rating.targetId)) issue('credibility_unknown_claim', 'Credibility rating refers to an unknown Claim.', rating.id, 'credibilityRatings.targetId');
    if (rating.targetKind === 'relation_assertion' && !(ledger.relationAssertions ?? []).some((x) => x.id === rating.targetId)) issue('credibility_unknown_claim', 'Credibility rating refers to an unknown relation assertion.', rating.id, 'credibilityRatings.targetId');
    if (rating.targetKind === 'entity_identity' && !(ledger.entityIdentityAssessments ?? []).some((x) => x.id === rating.targetId)) issue('credibility_unknown_claim', 'Credibility rating refers to an unknown entity identity assessment.', rating.id, 'credibilityRatings.targetId');
    if (!rating.actor.id.trim() || !rating.actor.name.trim()
      || (rating.actor.kind === 'model' && (!rating.actor.provider || !rating.actor.model))) {
      issue('credibility_missing_actor', 'Credibility rating must identify the human, agent, model or rule that produced it.', rating.id, 'credibilityRatings.actor');
    }
    if (!rating.rationale.trim() || !rating.rubricVersion.trim()
      || rating.interpretation !== 'evidence_strength_not_truth_probability') {
      issue('credibility_missing_rationale', 'Credibility rating requires rationale, rubric version and explicit non-probability semantics.', rating.id, 'credibilityRatings');
    }
    const dimensions = rating.dimensions as unknown as Record<string, unknown> | undefined;
    for (const dimension of requiredCredibilityDimensions) {
      if (!dimensions || !(dimension in dimensions)) {
        issue('credibility_missing_dimension', 'Every credibility rating must include all six rubric dimensions.', rating.id, 'credibilityRatings.dimensions.' + dimension);
      } else if (!credibilityLevels.includes(String(dimensions[dimension]))) {
        issue('credibility_invalid_dimensions', 'Unknown credibility dimension level.', rating.id, 'credibilityRatings.dimensions.' + dimension);
      }
    }
    for (const dimension of Object.keys(dimensions ?? {})) {
      if (!requiredCredibilityDimensions.includes(dimension as typeof requiredCredibilityDimensions[number])) {
        issue('credibility_invalid_dimensions', 'Unknown credibility dimension.', rating.id, 'credibilityRatings.dimensions.' + dimension);
      }
    }
    const passageIds = [...rating.supportingPassageIds, ...rating.contradictingPassageIds];
    if (passageIds.length === 0 && rating.searchRecordIds.length === 0) issue('credibility_missing_evidence', 'Credibility rating must reference inspected passages or completed search records.', rating.id, 'credibilityRatings');
    for (const searchId of rating.searchRecordIds) {
      if (!ledger.searches.some((x) => x.id === searchId && x.status === 'completed')) issue('credibility_missing_evidence', 'Credibility rating search references must resolve to completed searches.', rating.id, 'credibilityRatings.searchRecordIds');
    }
    if (rating.targetKind === 'claim') {
      for (const passageId of rating.supportingPassageIds) {
        if (!ledger.evidenceLinks.some((x) => x.claimId === rating.targetId && x.evidencePassageId === passageId && x.relation === 'supports')) issue('credibility_missing_evidence', 'Supporting passage must have a supports link to the rated Claim.', rating.id, 'credibilityRatings.supportingPassageIds');
      }
      for (const passageId of rating.contradictingPassageIds) {
        if (!ledger.evidenceLinks.some((x) => x.claimId === rating.targetId && x.evidencePassageId === passageId && x.relation === 'contradicts')) issue('credibility_missing_evidence', 'Contradicting passage must have a contradicts link to the rated Claim.', rating.id, 'credibilityRatings.contradictingPassageIds');
      }
    }
    if (rating.targetKind === 'relation_assertion') {
      for (const passageId of passageIds) {
        if (!(ledger.relationEvidenceLinks ?? []).some((x) => x.relationAssertionId === rating.targetId && x.evidencePassageId === passageId)) issue('credibility_missing_evidence', 'Passage must be linked directly to the rated relation assertion.', rating.id, 'credibilityRatings');
      }
    }
    if (rating.targetKind === 'entity_identity') {
      const identity = (ledger.entityIdentityAssessments ?? []).find((x) => x.id === rating.targetId);
      for (const passageId of passageIds) {
        if (!identity?.evidencePassageIds.includes(passageId)) issue('credibility_missing_evidence', 'Passage must be part of the rated entity identity assessment.', rating.id, 'credibilityRatings');
      }
    }
    for (const passageId of passageIds) {
      if (!passageById.has(passageId)) issue('credibility_unknown_passage', 'Credibility rating refers to an unknown inspected passage.', rating.id, 'credibilityRatings');
    }
  }

  const relationAssertionIds = new Set((ledger.relationAssertions ?? []).map((item) => item.id));
  const relationAssessmentById = new Map<string, RelationVerificationAssessment>();
  for (const assessment of ledger.relationAssessments ?? []) {
    const current = relationAssessmentById.get(assessment.relationAssertionId);
    if (!current || Date.parse(assessment.checkedAt) >= Date.parse(current.checkedAt)) relationAssessmentById.set(assessment.relationAssertionId, assessment);
  }
  const relationRecordIds = new Set<string>();
  for (const record of ledger.relationAuditRecords ?? []) {
    if (!relationAssertionIds.has(record.relationAssertionId)) issue('relation_audit_unknown_assertion', 'Relation audit record refers to an unknown assertion.', record.relationAssertionId, 'relationAuditRecords.relationAssertionId');
    if (relationRecordIds.has(record.relationAssertionId)) issue('duplicate_relation_audit_record', 'Only one current research status record is allowed per relation assertion.', record.relationAssertionId, 'relationAuditRecords');
    relationRecordIds.add(record.relationAssertionId);
  }
  for (const assertion of ledger.relationAssertions ?? []) {
    if (!relationRecordIds.has(assertion.id)) issue('relation_missing_audit_record', 'Every extracted relation requires an independent research status record.', assertion.id, 'relationAuditRecords');
    const record = (ledger.relationAuditRecords ?? []).find((x) => x.relationAssertionId === assertion.id);
    const assessment = relationAssessmentById.get(assertion.id);
    if (record && ['completed', 'no_relevant_evidence', 'conflicting_evidence'].includes(record.status) && !assessment) {
      issue('relation_missing_assessment', 'Terminal relation status requires a relation-specific assessment.', assertion.id, 'relationAssessments');
    }
    if (record?.status === 'no_relevant_evidence') {
      const searched = ledger.searches.some((x) => x.relationIds?.includes(assertion.id)
        && ['support', 'independent'].includes(x.intent) && x.status === 'completed');
      if (!searched) issue('relation_no_evidence_without_search', 'No-evidence relation status requires a completed relation-specific support or independent search.', assertion.id, 'searches');
    }
    if (record && (record.independentSearchRequired || record.counterSearchRequired)) {
      const requiredIntents: SearchIntent[] = [];
      if (record.independentSearchRequired) requiredIntents.push('independent');
      if (record.counterSearchRequired) requiredIntents.push('counter');
      for (const intent of requiredIntents) {
        if (!ledger.searches.some((x) => x.relationIds?.includes(assertion.id) && x.intent === intent && x.status === 'completed')) {
          issue('relation_no_evidence_without_search', 'Relation requires a completed ' + intent + ' search.', assertion.id, 'searches');
        }
      }
    }
    if (record?.status === 'no_relevant_evidence' && assessment?.verdict !== 'unverifiable') {
      issue('relation_missing_assessment', 'A relation with no relevant evidence must be assessed as unverifiable.', assertion.id, 'relationAssessments.verdict');
    }
  }
  for (const assessment of ledger.relationAssessments ?? []) {
    if (!relationAssertionIds.has(assessment.relationAssertionId)) issue('relation_assessment_unknown_assertion', 'Relation assessment refers to an unknown assertion.', assessment.id, 'relationAssessments.relationAssertionId');
    if (!assessment.actor.id.trim() || !assessment.actor.name.trim() || (assessment.actor.kind === 'model' && (!assessment.actor.provider || !assessment.actor.model))) {
      issue('relation_assessment_missing_actor', 'Relation assessment must identify its assessor.', assessment.id, 'relationAssessments.actor');
    }
    const relationLinks = (ledger.relationEvidenceLinks ?? []).filter((x) => x.relationAssertionId === assessment.relationAssertionId);
    if (['supported', 'partially_supported', 'contradicted', 'outdated', 'misleading'].includes(assessment.verdict)
      && assessment.evidencePassageIds.length === 0) {
      issue('relation_assessment_without_evidence', 'An evidence-based relation verdict requires at least one inspected passage.', assessment.id, 'relationAssessments.evidencePassageIds');
    }
    if (assessment.verdict === 'supported' && !relationLinks.some((x) => x.relation === 'supports')) {
      issue('relation_assessment_verdict_evidence_mismatch', 'A supported relation verdict requires a supporting relation-evidence link.', assessment.id, 'relationAssessments.verdict');
    }
    if (assessment.verdict === 'contradicted' && !relationLinks.some((x) => x.relation === 'contradicts')) {
      issue('relation_assessment_verdict_evidence_mismatch', 'A contradicted relation verdict requires a contradicting relation-evidence link.', assessment.id, 'relationAssessments.verdict');
    }
    if (assessment.verdict === 'partially_supported' && !relationLinks.some((x) => x.relation === 'supports')) {
      issue('relation_assessment_verdict_evidence_mismatch', 'A partially supported relation verdict requires at least one supporting relation-evidence link.', assessment.id, 'relationAssessments.verdict');
    }
    for (const passageId of assessment.evidencePassageIds) {
      if (!passageById.has(passageId)) issue('relation_assessment_unknown_passage', 'Relation assessment refers to an unknown passage.', assessment.id, 'relationAssessments.evidencePassageIds');
      else if (!(ledger.relationEvidenceLinks ?? []).some((x) => x.relationAssertionId === assessment.relationAssertionId && x.evidencePassageId === passageId)) {
        issue('relation_assessment_passage_not_linked', 'Relation assessment evidence must be linked directly to that relation assertion.', assessment.id, 'relationAssessments.evidencePassageIds');
      }
    }
  }
  for (const link of ledger.relationEvidenceLinks ?? []) {
    if (!relationAssertionIds.has(link.relationAssertionId)) {
      issue('relation_evidence_unknown_assertion', 'Relation evidence link refers to an unknown relation assertion.', link.id, 'relationEvidenceLinks.relationAssertionId');
    }
    if (!passageById.has(link.evidencePassageId)) {
      issue('relation_evidence_unknown_passage', 'Relation evidence link refers to an unknown inspected passage.', link.id, 'relationEvidenceLinks.evidencePassageId');
    }
  }

  for (const search of ledger.searches) {
    for (const claimId of search.claimIds) {
      if (!claimIds.has(claimId)) issue('unknown_search_claim', 'Search record refers to an unknown Claim.', claimId, 'searches.claimIds');
    }
    for (const sourceId of search.resultSourceIds ?? []) {
      const source = sourceById.get(sourceId);
      if (!source || !source.discoveredBySearchIds?.includes(search.id)) {
        issue('search_source_link_invalid', 'Search result sources must resolve and link back to the search that discovered them.', search.id, 'searches.resultSourceIds');
      }
    }
  }
  for (const source of ledger.sources) {
    for (const parentId of source.derivedFrom) {
      if (!sourceById.has(parentId)) issue('unknown_source', 'Source lineage refers to an unknown upstream source.', source.id, 'sources.derivedFrom');
    }
  }
  for (const passage of ledger.passages) {
    if (!sourceById.has(passage.sourceId)) issue('unknown_source', 'Evidence passage refers to an unknown source.', passage.id, 'passages.sourceId');
    if (!passage.text.trim()) issue('unknown_passage', 'Evidence passage must contain inspected source text.', passage.id, 'passages.text');
  }
  if (ledger.status === 'completed') {
    const usedSourceIds = new Set<string>();
    for (const link of ledger.evidenceLinks) {
      if (link.relation === 'irrelevant') continue;
      const sourceId = passageById.get(link.evidencePassageId)?.sourceId;
      if (sourceId) usedSourceIds.add(sourceId);
    }
    for (const citation of ledger.citations) {
      for (const passageId of citation.inspectedPassageIds) {
        const sourceId = passageById.get(passageId)?.sourceId;
        if (sourceId) usedSourceIds.add(sourceId);
      }
    }
    for (const link of ledger.relationEvidenceLinks ?? []) {
      if (link.relation === 'irrelevant') continue;
      const sourceId = passageById.get(link.evidencePassageId)?.sourceId;
      if (sourceId) usedSourceIds.add(sourceId);
    }
    for (const challenge of ledger.challenges ?? []) {
      for (const passageId of challenge.evidencePassageIds) {
        const sourceId = passageById.get(passageId)?.sourceId;
        if (sourceId) usedSourceIds.add(sourceId);
      }
    }
    for (const sourceId of usedSourceIds) {
      const source = sourceById.get(sourceId);
      const capture = source?.artifactId ? artifactById.get(source.artifactId) : undefined;
      if (!source?.contentHash || !capture || capture.role !== 'source_capture'
        || capture.contentHash !== source.contentHash) {
        issue('used_source_snapshot_missing',
          'A source used by a completed verdict must point to an immutable source_capture artifact with a matching content hash.',
          sourceId, 'sources.artifactId');
      }
    }
  }
  for (const link of ledger.evidenceLinks) {
    if (!claimIds.has(link.claimId)) issue('evidence_link_without_claim', 'Evidence link refers to an unknown Claim.', link.claimId, 'evidenceLinks.claimId');
    const passage = passageById.get(link.evidencePassageId);
    if (!passage) issue('unknown_passage', 'Evidence link refers to an unknown passage.', link.evidencePassageId, 'evidenceLinks.evidencePassageId');
    else if (!sourceById.has(passage.sourceId)) issue('unknown_source', 'Evidence passage source is missing.', passage.id, 'passages.sourceId');
  }

  if (ledger.status === 'completed') {
    for (const link of ledger.evidenceLinks) {
      if (link.relation === 'irrelevant') continue;
      const passage = passageById.get(link.evidencePassageId);
      const location = passage?.location;
      const hasLocator = Boolean(location && (
        location.page !== undefined || location.section?.trim() || location.paragraph !== undefined
        || location.table?.trim() || location.figure?.trim() || location.locator?.trim()
      ));
      if (!passage || !location?.quote?.trim() || !hasLocator || !passage.text.includes(location.quote)) {
        issue('evidence_passage_locator_missing',
          'Evidence used in a completed audit must retain an exact inspected quote and a stable source locator.',
          link.evidencePassageId, 'passages.location');
      }
    }
  }

  for (const assessment of ledger.assessments) {
    if (ledger.status === 'completed' && (!assessment.actor?.id?.trim() || !assessment.actor?.name?.trim()
      || (assessment.actor.kind === 'model' && (!assessment.actor.provider || !assessment.actor.model)))) {
      issue('assessment_missing_actor', 'Completed verification assessments must identify their human, agent, model or rule assessor.', assessment.id, 'assessments.actor');
    }
    if (!claimIds.has(assessment.claimId)) {
      issue('assessment_unknown_claim', 'Assessment refers to an unknown Claim.', assessment.id, 'assessments.claimId');
    }
    for (const passageId of assessment.evidencePassageIds) {
      if (!passageById.has(passageId)) {
        issue('assessment_unknown_passage', 'Assessment refers to an unknown evidence passage.', assessment.id, 'assessments.evidencePassageIds');
      } else if (!ledger.evidenceLinks.some((x) => x.claimId === assessment.claimId && x.evidencePassageId === passageId)) {
        issue('assessment_passage_not_linked', 'Assessment evidence passage must have an explicit Claim-Evidence relation.', assessment.id, 'assessments.evidencePassageIds');
      }
    }
    const claimLinks = ledger.evidenceLinks.filter((x) => x.claimId === assessment.claimId && x.relation !== 'irrelevant');
    if (['supported', 'partially_supported', 'contradicted', 'outdated', 'misleading'].includes(assessment.verdict)
      && claimLinks.length === 0) {
      issue('assessment_without_evidence', 'Evidence-based verdict requires at least one relevant Claim-Evidence link.', assessment.id, 'assessments.verdict');
    }
    const hasSupports = claimLinks.some((link) => link.relation === 'supports');
    const hasContradicts = claimLinks.some((link) => link.relation === 'contradicts');
    const hasQualifies = claimLinks.some((link) => link.relation === 'qualifies');
    if (assessment.verdict === 'supported' && !hasSupports) {
      issue('assessment_verdict_evidence_mismatch', 'A supported verdict requires at least one supporting Claim-Evidence link.', assessment.id, 'assessments.verdict');
    }
    if (assessment.verdict === 'contradicted' && !hasContradicts) {
      issue('assessment_verdict_evidence_mismatch', 'A contradicted verdict requires at least one contradicting Claim-Evidence link.', assessment.id, 'assessments.verdict');
    }
    if (assessment.verdict === 'partially_supported' && (!(hasSupports || hasQualifies) || assessment.limitations.length === 0)) {
      issue('assessment_verdict_evidence_mismatch', 'A partially supported verdict requires supporting/qualifying evidence and an explicit limitation.', assessment.id, 'assessments.verdict');
    }
    if (assessment.verdict === 'misleading' && (!(hasContradicts || hasQualifies) || assessment.limitations.length === 0)) {
      issue('assessment_verdict_evidence_mismatch', 'A misleading verdict requires contradictory/qualifying evidence and an explicit account of the misleading omission or framing.', assessment.id, 'assessments.verdict');
    }
    if (assessment.verdict === 'outdated' && !hasContradicts) {
      issue('assessment_verdict_evidence_mismatch', 'An outdated verdict requires evidence that conflicts with the claim for the requested current period.', assessment.id, 'assessments.verdict');
    }
    if ((assessment.verdict === 'supported' || assessment.verdict === 'contradicted') && hasSupports && hasContradicts) {
      const reconciliation = assessment.evidenceReconciliation;
      const opposingRelation = assessment.verdict === 'supported' ? 'contradicts' : 'supports';
      if (!reconciliation?.rationale.trim() || reconciliation.decisiveFactors.length === 0
        || reconciliation.opposingPassageIds.length === 0) {
        issue('assessment_conflict_unresolved', 'Opposing inspected evidence must be explicitly reconciled before issuing an unqualified supported/contradicted verdict.', assessment.id, 'assessments.evidenceReconciliation');
      } else {
        for (const passageId of reconciliation.opposingPassageIds) {
          if (!claimLinks.some((link) => link.evidencePassageId === passageId && link.relation === opposingRelation)) {
            issue('assessment_conflict_unresolved', 'Reconciliation must reference an inspected passage on the opposing evidence side.', passageId, 'assessments.evidenceReconciliation.opposingPassageIds');
          }
        }
      }
    }
    if (recordByClaim.get(assessment.claimId)?.status === 'conflicting_evidence') {
      const hasSupport = claimLinks.some((x) => x.relation === 'supports');
      const hasContradiction = claimLinks.some((x) => x.relation === 'contradicts');
      if (!hasSupport || !hasContradiction) {
        issue('conflicting_evidence_missing_both_sides', 'Conflicting evidence status requires both supporting and contradicting links.', assessment.id, 'evidenceLinks');
      }
    }
  }

  for (const citation of ledger.citations) {
    if (!claimIds.has(citation.claimId)) issue('unknown_claim', 'Citation audit refers to an unknown Claim.', citation.claimId, 'citations.claimId');
    if (!ledger.claims.find((x) => x.id === citation.claimId)?.citationMarkers.includes(citation.marker)) {
      issue('citation_marker_unchecked', 'Citation marker is not present in the Claim.', citation.id, 'citations.marker');
    }
    if (citation.sourceId && !sourceById.has(citation.sourceId)) issue('citation_source_unknown', 'Citation refers to an unknown source.', citation.id, 'citations.sourceId');
    if (citation.resolution === 'resolved' && !citation.sourceId) issue('citation_source_missing', 'Resolved citation requires a source record.', citation.id, 'citations.sourceId');
    if (citation.support !== 'not_assessed' && citation.support !== 'unresolved'
      && ['blocked', 'paywalled', 'snippet_only', 'not_attempted'].includes(citation.access)) {
      issue('citation_access_overstated', 'Citation support cannot be asserted from blocked, paywalled, snippet-only or uninspected content.', citation.id, 'citations.support');
    }
    if (citation.identity === 'exact_match' && citation.resolution !== 'resolved' && citation.resolution !== 'redirected') {
      issue('citation_identity_unresolved', 'Exact identity requires a resolved source or verified redirect.', citation.id, 'citations.identity');
    }
    if (citation.locator === 'located' && citation.inspectedPassageIds.length === 0) {
      issue('citation_locator_unverified', 'Located citation requires at least one inspected passage.', citation.id, 'citations.inspectedPassageIds');
    }
    for (const passageId of citation.inspectedPassageIds) {
      const passage = passageById.get(passageId);
      if (!passage) issue('unknown_passage', 'Citation refers to an unknown inspected passage.', passageId, 'citations.inspectedPassageIds');
      else {
        if (citation.sourceId && passage.sourceId !== citation.sourceId) {
          issue('citation_passage_source_mismatch', 'Inspected citation passage must belong to the cited source.', citation.id, 'citations.inspectedPassageIds');
        }
        if (!passage.location?.quote?.trim()) {
          issue('citation_locator_unverified', 'Inspected citation passage requires an exact quote and source locator.', passageId, 'passages.location');
        }
      }
    }
    if (['supports', 'contradicts', 'qualifies', 'irrelevant'].includes(citation.support)
      && citation.inspectedPassageIds.length === 0) {
      issue('citation_support_without_passage', 'A support relation requires an inspected evidence passage.', citation.id, 'citations.support');
    }
  }

  for (const check of ledger.numericChecks) {
    if (!claimIds.has(check.claimId)) issue('numeric_check_without_claim', 'Numeric check refers to an unknown Claim.', check.id, 'numericChecks.claimId');
    if (Object.keys(check.inputs).length === 0) issue('numeric_check_missing_inputs', 'Numeric check must preserve its calculation inputs.', check.id, 'numericChecks.inputs');
    if (!check.formula.trim() || !Number.isFinite(check.reportedValue) || !Number.isFinite(check.calculatedValue)) {
      issue('numeric_check_invalid', 'Numeric check requires a formula and finite reported/calculated values.', check.id, 'numericChecks');
    }
    const absoluteTolerance = check.absoluteTolerance ?? 0;
    const relativeTolerance = check.relativeTolerance ?? 0;
    if (!Number.isFinite(absoluteTolerance) || absoluteTolerance < 0
      || !Number.isFinite(relativeTolerance) || relativeTolerance < 0) {
      issue('numeric_check_invalid', 'Numeric tolerances must be finite and non-negative.', check.id, 'numericChecks');
      continue;
    }
    if (!check.operation) {
      if (ledger.status === 'completed') {
        issue('numeric_check_invalid', 'A completed numeric check must declare an allow-listed operation so its result can be recomputed.', check.id, 'numericChecks.operation');
      }
      continue;
    }
    try {
      const recomputed = calculateNumericOperation(check.operation, check.inputs);
      if (!Number.isFinite(recomputed)
        || Math.abs(recomputed - check.calculatedValue) > Math.max(1e-12, Math.abs(recomputed) * 1e-10)) {
        issue('numeric_calculation_mismatch', 'Recorded calculatedValue does not match the deterministic result from operation and inputs.', check.id, 'numericChecks.calculatedValue');
        continue;
      }
      const difference = Math.abs(check.reportedValue - recomputed);
      const withinTolerance = difference <= Math.max(absoluteTolerance, Math.abs(recomputed) * relativeTolerance);
      if (check.passed !== withinTolerance) {
        issue('numeric_check_result_mismatch', 'Numeric pass/fail flag does not match the reported value, recomputed result and tolerances.', check.id, 'numericChecks.passed');
      }
    } catch (error) {
      issue('numeric_check_invalid', error instanceof Error ? error.message : 'Numeric operation or inputs are invalid.', check.id, 'numericChecks.operation');
    }
  }


  const challengeTargetKey = (target: { kind: string; id: string }) => target.kind + ':' + target.id;
  const selection = ledger.challengeSelection;
  const challenges = ledger.challenges ?? [];
  if (selection) {
    if (!Number.isFinite(selection.sampleRate) || selection.sampleRate < 0 || selection.sampleRate > 1
      || !Number.isSafeInteger(selection.maxRandomTargets) || selection.maxRandomTargets < 1
      || !selection.samplingKey.trim() || !selection.decidedAt.trim() || !selection.reason.trim()) {
      issue('challenge_selection_invalid', 'Challenger selection requires a valid sampling rate, stable key, timestamp and reason.', ledger.auditId, 'challengeSelection');
    }
    const selectedTargets = new Set<string>();
    const seenDecisionTargets = new Set<string>();
    for (const decision of selection.decisions) {
      const key = challengeTargetKey(decision.target);
      if (seenDecisionTargets.has(key)) {
        issue('challenge_selection_invalid', 'A challenge target can appear only once in the selection record.', key, 'challengeSelection.decisions');
      }
      seenDecisionTargets.add(key);
      if (!decision.target.id.trim() || !Number.isFinite(decision.sampleValue)
        || decision.sampleValue < 0 || decision.sampleValue >= 1
        || decision.sampleValue !== computeChallengeSampleValue(selection.samplingKey, decision.target)) {
        issue('challenge_selection_invalid', 'Challenge target selection requires a valid target and stable sample value.', key, 'challengeSelection.decisions');
      }
      if (decision.selected && selectedTargets.has(key)) {
        issue('challenge_selection_invalid', 'A challenge target can be selected only once.', key, 'challengeSelection.decisions');
      }
      if (decision.selected) selectedTargets.add(key);
    }
    if (!['user_requested', 'material_risk', 'random_sample', 'not_selected', 'disabled_by_user'].includes(selection.trigger)
      || selection.policyVersion !== 'challenger-sampling-v1') {
      issue('challenge_selection_invalid', 'Unknown Challenger trigger or sampling policy version.', ledger.auditId, 'challengeSelection');
    }
    const expectedRandomSelection = new Set(selection.decisions
      .filter((decision) => decision.sampleValue < selection.sampleRate)
      .sort((a, b) => a.sampleValue - b.sampleValue)
      .slice(0, selection.maxRandomTargets)
      .map((decision) => challengeTargetKey(decision.target)));
    if (selection.trigger === 'material_risk') {
      const cap = selection.maxMaterialRiskTargets;
      if (!Number.isSafeInteger(cap) || (cap ?? 0) < 1 || selectedTargets.size === 0
        || selectedTargets.size > (cap ?? 0)
        || selection.decisions.some((decision) => decision.selected && !decision.riskReason?.trim())) {
        issue('challenge_selection_invalid', 'Material-risk selection requires a positive cap and a recorded reason for each selected target.', ledger.auditId, 'challengeSelection');
      }
    }
    if (selection.trigger === 'random_sample' || selection.trigger === 'not_selected') {
      for (const decision of selection.decisions) {
        if (decision.selected !== expectedRandomSelection.has(challengeTargetKey(decision.target))) {
          issue('challenge_selection_invalid', 'Random selection does not match the recorded rate, cap and sample values.', ledger.auditId, 'challengeSelection.decisions');
        }
      }
      if (selection.trigger === 'random_sample' && expectedRandomSelection.size === 0) {
        issue('challenge_selection_invalid', 'Random selection was recorded although no target met the sample policy.', ledger.auditId, 'challengeSelection.trigger');
      }
      if (selection.trigger === 'not_selected' && expectedRandomSelection.size > 0) {
        issue('challenge_selection_invalid', 'A target met the sample policy but the run was recorded as not selected.', ledger.auditId, 'challengeSelection.trigger');
      }
    }
    if (selection.trigger === 'user_requested' && selection.decisions.some((decision) => !decision.selected)) {
      issue('challenge_selection_invalid', 'An explicit user request must select every eligible target in the selection record.', ledger.auditId, 'challengeSelection.decisions');
    }
    if (['not_selected', 'disabled_by_user'].includes(selection.trigger) && selectedTargets.size > 0) {
      issue('challenge_selection_invalid', 'A non-active challenge run cannot contain selected targets.', ledger.auditId, 'challengeSelection.trigger');
    }
    if (['user_requested', 'random_sample', 'material_risk'].includes(selection.trigger) && selectedTargets.size === 0) {
      issue('challenge_selection_invalid', 'A triggered challenge run must select at least one target.', ledger.auditId, 'challengeSelection.decisions');
    }
    for (const key of selectedTargets) {
      if (!challenges.some((challenge) => challengeTargetKey(challenge.target) === key)) {
        issue('challenge_missing_assessment', 'Every selected challenge target requires its own ChallengeAssessment.', key, 'challenges');
      }
    }
    for (const challenge of challenges) {
      if (!selectedTargets.has(challengeTargetKey(challenge.target))) {
        issue('challenge_target_mismatch', 'ChallengeAssessment target was not selected by this audit.', challenge.id, 'challenges.target');
      }
      if (challenge.trigger !== selection.trigger) {
        issue('challenge_target_mismatch', 'Challenge trigger must match the audit-level selection.', challenge.id, 'challenges.trigger');
      }
    }
  } else if (challenges.length > 0) {
    issue('challenge_selection_invalid', 'Challenge assessments require an audit-level selection decision.', ledger.auditId, 'challengeSelection');
  }

  for (const challenge of challenges) {
    if (challenge.target.kind === 'claim' && !claimIds.has(challenge.target.id)) {
      issue('challenge_target_mismatch', 'Challenge refers to an unknown Claim.', challenge.id, 'challenges.target');
    }
    if (challenge.target.kind === 'relation_assertion'
      && !(ledger.relationAssertions ?? []).some((x) => x.id === challenge.target.id)) {
      issue('challenge_target_mismatch', 'Challenge refers to an unknown relation assertion.', challenge.id, 'challenges.target');
    }
    if (challenge.target.kind === 'trust_source'
      && !(ledger.trustedSources ?? []).some((x) => x.id === challenge.target.id)) {
      issue('challenge_target_mismatch', 'Challenge refers to a trust source not snapshotted in this audit.', challenge.id, 'challenges.target');
    }
    if (challenge.target.kind === 'assumption'
      && !(ledger.assumptions ?? []).some((x) => x.id === challenge.target.id && x.status === 'active')) {
      issue('challenge_target_mismatch', 'Challenge refers to an unknown or inactive assumption.', challenge.id, 'challenges.target');
    }
    if (challenge.target.kind === 'reasoning_issue'
      && !(ledger.reasoningIssues ?? []).some((x) => x.id === challenge.target.id
        && ['suspected', 'substantiated'].includes(x.status))) {
      issue('challenge_target_mismatch', 'Challenge refers to an unknown, dismissed or addressed reasoning issue.', challenge.id, 'challenges.target');
    }
    for (const graphIssue of validateChallengeQuestionTree(challenge.questions)) {
      issue('challenge_assessment_invalid', graphIssue, challenge.id, 'challenges.questions');
    }
    for (const passageId of challenge.evidencePassageIds) {
      if (!passageById.has(passageId)) issue('challenge_evidence_missing', 'Challenge refers to an unknown inspected evidence passage.', passageId, 'challenges.evidencePassageIds');
    }
    for (const searchId of challenge.counterSearchIds) {
      const search = ledger.searches.find((x) => x.id === searchId);
      if (!search || search.status !== 'completed' || search.intent !== 'counter') {
        issue('challenge_search_missing', 'Challenge requires completed counter-evidence search records.', challenge.id, 'challenges.counterSearchIds');
        continue;
      }
      if (challenge.target.kind === 'claim' && !search.claimIds.includes(challenge.target.id)) {
        issue('challenge_search_missing', 'Counter search must be linked to the challenged Claim.', challenge.id, 'challenges.counterSearchIds');
      }
      if (challenge.target.kind === 'relation_assertion' && !search.relationIds?.includes(challenge.target.id)) {
        issue('challenge_search_missing', 'Counter search must be linked to the challenged relation.', challenge.id, 'challenges.counterSearchIds');
      }
      if (challenge.target.kind === 'trust_source' && !search.trustSourceIds?.includes(challenge.target.id)) {
        issue('challenge_search_missing', 'Counter search must be linked to the challenged trust source.', challenge.id, 'challenges.counterSearchIds');
      }
      if (challenge.target.kind === 'assumption' && !search.assumptionIds?.includes(challenge.target.id)) {
        issue('challenge_search_missing', 'Counter search must be linked to the challenged assumption.', challenge.id, 'challenges.counterSearchIds');
      }
      if (challenge.target.kind === 'reasoning_issue' && !search.reasoningIssueIds?.includes(challenge.target.id)) {
        issue('challenge_search_missing', 'Counter search must be linked to the challenged reasoning issue.', challenge.id, 'challenges.counterSearchIds');
      }
    }
    if (!challenge.actor.id.trim() || !challenge.actor.name.trim()
      || (challenge.actor.kind === 'model' && (!challenge.actor.provider || !challenge.actor.model || !challenge.promptVersion.trim()))) {
      issue('challenge_assessment_invalid', 'Challenge must preserve an attributable actor and model prompt provenance.', challenge.id, 'challenges.actor');
    }
    if (challenge.status === 'completed') {
      if (!challenge.completedAt || !challenge.outcome || !challenge.rationale?.trim()
        || challenge.counterSearchIds.length === 0) {
        issue('challenge_assessment_invalid', 'Completed challenge requires a completion time, outcome, rationale and counter-search record.', challenge.id, 'challenges');
      }
      if (challenge.questions.some((x) => x.status === 'open')) {
        issue('challenge_assessment_invalid', 'Completed challenge cannot leave open questions in its decision tree.', challenge.id, 'challenges.questions');
      }
      if (challenge.outcome && challenge.outcome !== 'unresolved' && challenge.evidencePassageIds.length === 0) {
        issue('challenge_evidence_missing', 'A resolved challenge outcome requires inspected evidence passages.', challenge.id, 'challenges.evidencePassageIds');
      }
      if (challenge.outcome === 'unresolved' && challenge.limitations.length === 0) {
        issue('challenge_assessment_invalid', 'An unresolved challenge must explain what remains unknown.', challenge.id, 'challenges.limitations');
      }
    }
    if (challenge.status === 'blocked' && !challenge.blockedReason?.trim()) {
      issue('challenge_assessment_invalid', 'Blocked challenge requires an explicit reason.', challenge.id, 'challenges.blockedReason');
    }
    if (ledger.status === 'completed' && challenge.status !== 'completed') {
      issue('completed_audit_has_open_challenges', 'An audit cannot be completed while a selected challenge remains open or blocked.', challenge.id, 'challenges.status');
    }
  }
  if (ledger.status === 'completed' && ledger.document.inputMode && !selection) {
    issue('challenge_selection_invalid', 'A completed audit with an explicit input mode must retain the Challenger selection decision, including non-selection.', ledger.auditId, 'challengeSelection');
  }
  if (ledger.status === 'completed' && selection && selection.trigger !== 'not_selected'
    && selection.decisions.filter((decision) => decision.selected).length !== challenges.filter((x) => x.status === 'completed').length) {
    issue('completed_audit_has_open_challenges', 'Every selected challenge must be completed before completing the audit.', ledger.auditId, 'challenges');
  }

  const openClaims = ledger.claimRecords.filter((x) => !['completed', 'no_relevant_evidence', 'conflicting_evidence'].includes(x.status));
  if (ledger.status === 'completed' && openClaims.length > 0) {
    issue('completed_audit_has_open_claims', 'An audit cannot be completed while Claim research remains open.', ledger.auditId, 'status');
  }
  const openRelations = (ledger.relationAuditRecords ?? []).filter((x) => !['completed', 'no_relevant_evidence', 'conflicting_evidence'].includes(x.status));
  if (ledger.status === 'completed' && openRelations.length > 0) issue('completed_audit_has_open_relations', 'An audit cannot be completed while relation verification remains open.', ledger.auditId, 'relationAuditRecords');
  if (ledger.status === 'completed' && ledger.blocks.some((x) => x.disposition === 'unreadable')) {
    issue('completed_audit_has_unreadable_blocks', 'An audit with unreadable document blocks cannot be marked completed.', ledger.auditId, 'blocks');
  }
  if (ledger.status === 'completed' && !ledger.completedAt) {
    issue('completed_audit_missing_timestamp', 'Completed audit requires completedAt.', ledger.auditId, 'completedAt');
  }

  const completedClaims = [...recordByClaim.values()].filter((x) => ['completed', 'no_relevant_evidence', 'conflicting_evidence'].includes(x.status)).length;
  return {
    valid: issues.length === 0,
    issues,
    summary: {
      blocks: ledger.blocks.length,
      claims: ledger.claims.length,
      completedClaims,
      openClaims: Math.max(0, ledger.claims.length - completedClaims),
      sources: ledger.sources.length,
      inspectedPassages: ledger.passages.length,
      evidenceLinks: ledger.evidenceLinks.length,
    },
  };
}
