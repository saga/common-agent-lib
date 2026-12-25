import type { AssessmentActor, Claim, ClaimEvidenceLink, EvidencePassage, EvidenceSource, VerificationAssessment } from './index.js';
import type {
  AuditAssumption, ClaimAuditRecord, RelationAssertion, RelationAuditRecord,
  RelationEvidenceLink, RelationVerificationAssessment, ReasoningIssue,
} from './audit.js';
import type { TrustSourceSnapshot } from './trust-sources.js';

export type ChallengeTrigger = 'user_requested' | 'material_risk' | 'random_sample' | 'not_selected' | 'disabled_by_user';
export type ChallengeTargetKind = 'claim' | 'relation_assertion' | 'trust_source' | 'assumption' | 'reasoning_issue';
export type ChallengeOutcome = 'withstood' | 'weakened' | 'refuted' | 'unresolved';
export type ChallengeQuestionKind = 'fact' | 'assumption' | 'decision';
export type ChallengeQuestionStatus = 'open' | 'answered' | 'researched' | 'deferred';

export interface ChallengeTargetRef {
  kind: ChallengeTargetKind;
  id: string;
  label?: string;
}

export interface ChallengeTargetDecision {
  target: ChallengeTargetRef;
  selected: boolean;
  sampleValue: number;
  /** Why a target qualified for automatic high-impact selection, when applicable. */
  riskReason?: string;
}

export interface ChallengerSelection {
  trigger: ChallengeTrigger;
  sampleRate: number;
  maxRandomTargets: number;
  /** Cap for deterministic material-risk selection; separate from random sampling. */
  maxMaterialRiskTargets?: number;
  samplingKey: string;
  policyVersion: 'challenger-sampling-v1';
  decidedAt: string;
  decisions: ChallengeTargetDecision[];
  reason: string;
}

export interface ChallengeQuestion {
  id: string;
  kind: ChallengeQuestionKind;
  text: string;
  prerequisiteIds: string[];
  recommendedAnswer?: string;
  status: ChallengeQuestionStatus;
  answer?: string;
  answeredBy?: string;
  answeredAt?: string;
  deferredReason?: string;
}

export interface ChallengeAssessment {
  id: string;
  target: ChallengeTargetRef;
  trigger: Exclude<ChallengeTrigger, 'not_selected' | 'disabled_by_user'>;
  status: 'planned' | 'in_progress' | 'completed' | 'blocked';
  questions: ChallengeQuestion[];
  counterSearchIds: string[];
  evidencePassageIds: string[];
  outcome?: ChallengeOutcome;
  rationale?: string;
  limitations: string[];
  blockedReason?: string;
  actor: AssessmentActor;
  promptVersion: string;
  createdAt: string;
  completedAt?: string;
  supersedesChallengeId?: string;
}

export interface ChallengeCandidateInput {
  claims: Claim[];
  relationAssertions?: RelationAssertion[];
  assumptions?: AuditAssumption[];
  trustedSources?: TrustSourceSnapshot[];
  sources: EvidenceSource[];
  passages: EvidencePassage[];
  evidenceLinks: ClaimEvidenceLink[];
  relationEvidenceLinks?: RelationEvidenceLink[];
  reasoningIssues?: ReasoningIssue[];
  claimRecords?: ClaimAuditRecord[];
  assessments?: VerificationAssessment[];
  relationAuditRecords?: RelationAuditRecord[];
  relationAssessments?: RelationVerificationAssessment[];
}

export interface MaterialChallengeRisk {
  target: ChallengeTargetRef;
  severity: 'high' | 'critical';
  reason: string;
}

/**
 * Derive a small set of material challenge targets. The caller may add explicit
 * user-nominated targets; incidental claims are intentionally not all sampled.
 */
export function collectChallengeCandidates(input: ChallengeCandidateInput): ChallengeTargetRef[] {
  const candidates = new Map<string, ChallengeTargetRef>();
  const add = (target: ChallengeTargetRef): void => {
    candidates.set(target.kind + ':' + target.id, target);
  };
  const materialClaims = new Set<string>();
  for (const claim of input.claims) {
    const material = claim.priority === 'critical' || claim.priority === 'high'
      || (claim.kind === 'causal' && claim.priority !== 'low');
    if (material) {
      materialClaims.add(claim.id);
      add({ kind: 'claim', id: claim.id, label: claim.text });
    }
  }
  for (const finding of input.reasoningIssues ?? []) {
    if (['suspected', 'substantiated'].includes(finding.status) && finding.materiality !== 'low') {
      add({
        kind: 'reasoning_issue',
        id: finding.id,
        label: finding.kind + ' on ' + finding.claimId + ': ' + finding.description,
      });
    }
  }
  const materialRelationIds = new Set<string>();
  for (const relation of input.relationAssertions ?? []) {
    if (relation.claimIds.some((id) => materialClaims.has(id))) {
      materialRelationIds.add(relation.id);
      add({ kind: 'relation_assertion', id: relation.id, label: relation.subject + ' ' + relation.predicate + ' ' + relation.object });
    }
  }
  for (const assumption of input.assumptions ?? []) {
    if (assumption.status === 'active' && assumption.sourceClaimIds.some((id) => materialClaims.has(id))) {
      add({ kind: 'assumption', id: assumption.id, label: assumption.text });
    }
  }
  const sourceById = new Map(input.sources.map((source) => [source.id, source]));
  const passageById = new Map(input.passages.map((passage) => [passage.id, passage]));
  const approvedTrustSourceIds = new Set((input.trustedSources ?? [])
    .filter((source) => source.reviewStatus === 'approved')
    .map((source) => source.id));
  const usedTrustSourceIds = new Set<string>();
  const usedEvidencePassageIds = new Set([
    ...input.evidenceLinks
      .filter((link) => materialClaims.has(link.claimId))
      .map((link) => link.evidencePassageId),
    ...(input.relationEvidenceLinks ?? [])
      .filter((link) => materialRelationIds.has(link.relationAssertionId))
      .map((link) => link.evidencePassageId),
  ]);
  for (const evidencePassageId of usedEvidencePassageIds) {
    const passage = passageById.get(evidencePassageId);
    const source = passage ? sourceById.get(passage.sourceId) : undefined;
    const trustSourceId = source?.trustSourceRef?.id;
    if (trustSourceId && approvedTrustSourceIds.has(trustSourceId)) usedTrustSourceIds.add(trustSourceId);
  }
  for (const source of input.trustedSources ?? []) {
    if (usedTrustSourceIds.has(source.id)) {
      add({ kind: 'trust_source', id: source.id, label: source.title });
    }
  }
  return [...candidates.values()];
}

/**
 * Identify only material unresolved risks. Ordinary causal Claims with a clear,
 * well-supported assessment do not trigger extra work.
 */
export function collectMaterialChallengeRisks(input: ChallengeCandidateInput): MaterialChallengeRisk[] {
  const candidates = new Map(collectChallengeCandidates(input)
    .map((target) => [target.kind + ':' + target.id, target]));
  const risks = new Map<string, MaterialChallengeRisk>();
  const add = (target: ChallengeTargetRef, reason: string, severity: 'high' | 'critical' = 'high') => {
    const key = target.kind + ':' + target.id;
    if (!candidates.has(key)) return;
    const prior = risks.get(key);
    if (!prior || (severity === 'critical' && prior.severity !== 'critical')) {
      risks.set(key, { target, severity, reason });
    }
  };
  const latestByClaim = new Map<string, VerificationAssessment>();
  for (const assessment of input.assessments ?? []) {
    const prior = latestByClaim.get(assessment.claimId);
    if (!prior || Date.parse(assessment.checkedAt) >= Date.parse(prior.checkedAt)) latestByClaim.set(assessment.claimId, assessment);
  }
  const recordByClaim = new Map((input.claimRecords ?? []).map((record) => [record.claimId, record]));
  const materialClaimIds = new Set(input.claims
    .filter((claim) => claim.priority === 'critical' || claim.priority === 'high')
    .map((claim) => claim.id));
  for (const claim of input.claims) {
    if (!materialClaimIds.has(claim.id)) continue;
    const assessment = latestByClaim.get(claim.id);
    const record = recordByClaim.get(claim.id);
    const links = input.evidenceLinks.filter((link) => link.claimId === claim.id);
    const hasBothSides = links.some((link) => link.relation === 'supports')
      && links.some((link) => link.relation === 'contradicts');
    if (record?.status === 'conflicting_evidence' || hasBothSides) {
      add({ kind: 'claim', id: claim.id, label: claim.text },
        'Material Claim has evidence on both sides; its resolution needs an independent countercase.',
        claim.priority === 'critical' ? 'critical' : 'high');
    } else if (claim.kind === 'causal' && assessment
      && ['partially_supported', 'unverifiable', 'misleading'].includes(assessment.verdict)) {
      add({ kind: 'claim', id: claim.id, label: claim.text },
        'Material causal Claim remains ' + assessment.verdict + '; test alternative explanations and the causal mechanism.',
        claim.priority === 'critical' ? 'critical' : 'high');
    } else if (claim.priority === 'critical' && assessment?.confidence === 'low') {
      add({ kind: 'claim', id: claim.id, label: claim.text },
        'Critical Claim has low assessment confidence and requires an independent challenge.', 'critical');
    }
  }
  const materialRelationIds = new Set((input.relationAssertions ?? [])
    .filter((relation) => relation.claimIds.some((id) => materialClaimIds.has(id)))
    .map((relation) => relation.id));
  const relationRecordById = new Map((input.relationAuditRecords ?? [])
    .map((record) => [record.relationAssertionId, record]));
  const latestRelationAssessment = new Map<string, RelationVerificationAssessment>();
  for (const assessment of input.relationAssessments ?? []) {
    const prior = latestRelationAssessment.get(assessment.relationAssertionId);
    if (!prior || Date.parse(assessment.checkedAt) >= Date.parse(prior.checkedAt)) latestRelationAssessment.set(assessment.relationAssertionId, assessment);
  }
  for (const relation of input.relationAssertions ?? []) {
    if (!materialRelationIds.has(relation.id)) continue;
    const record = relationRecordById.get(relation.id);
    const assessment = latestRelationAssessment.get(relation.id);
    const links = (input.relationEvidenceLinks ?? []).filter((link) => link.relationAssertionId === relation.id);
    const hasBothSides = links.some((link) => link.relation === 'supports')
      && links.some((link) => link.relation === 'contradicts');
    if (record?.status === 'conflicting_evidence' || hasBothSides
      || (assessment && ['partially_supported', 'unverifiable', 'misleading'].includes(assessment.verdict))) {
      add({ kind: 'relation_assertion', id: relation.id,
        label: relation.subject + ' ' + relation.predicate + ' ' + relation.object },
      'Material relation remains disputed or unresolved; independently test the asserted relationship.');
    }
  }
  for (const finding of input.reasoningIssues ?? []) {
    if (['suspected', 'substantiated'].includes(finding.status) && finding.materiality === 'high') {
      add({ kind: 'reasoning_issue', id: finding.id,
        label: finding.kind + ' on ' + finding.claimId + ': ' + finding.description },
      'A high-materiality reasoning issue remains open: ' + finding.rationale);
    }
  }
  return [...risks.values()].sort((a, b) =>
    (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1)
      || (a.target.kind + ':' + a.target.id).localeCompare(b.target.kind + ':' + b.target.id));
}

const EXPLICIT_CHALLENGE = /(?:挑战|质疑|反证|反驳|压力测试|找漏洞|挑错|grill(?:ing)?|challenge(?:r)?|stress[- ]?test|falsif(?:y|ication)|red[- ]?team|devil['’]?s advocate)/i;
const DISABLE_CHALLENGE = /(?:不要|别|不做|不需要|无需|不启用|不进行|不执行|不开展|不再|不).{0,10}(?:挑战|质疑|反证|挑战者)|\b(?:no|skip|disable|turn off)\s+(?:the\s+)?(?:challenger|challenge|grilling)\b|\b(?:do not|don't)\s+(?:(?:run|use|start|perform)\s+(?:the\s+)?)?(?:challenger|challenge|grilling)\b/i;

function hash32(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function computeChallengeSampleValue(samplingKey: string, target: ChallengeTargetRef): number {
  return hash32(samplingKey + ':' + target.kind + ':' + target.id) / 0x1_0000_0000;
}

export function isChallengeDisabled(prompt: string): boolean {
  return Boolean(prompt.trim()) && DISABLE_CHALLENGE.test(prompt);
}

export function isChallengeRequested(prompt: string): boolean {
  if (!prompt.trim() || isChallengeDisabled(prompt)) return false;
  return EXPLICIT_CHALLENGE.test(prompt);
}

/**
 * Selects challenge targets deterministically so the random sample is reproducible
 * and can be recorded in the audit ledger. Explicit user requests select every
 * supplied target. Material unresolved risks are selected deterministically,
 * while random sampling remains opt-in and independently capped.
 */
export function selectChallengeTargets(input: {
  auditId: string;
  prompt?: string;
  targets: ChallengeTargetRef[];
  materialRisks?: MaterialChallengeRisk[];
  sampleRate?: number;
  seed?: string;
  maxRandomTargets?: number;
  maxMaterialRiskTargets?: number;
  decidedAt?: string;
}): ChallengerSelection {
  if (!input.auditId.trim()) throw new TypeError('auditId is required.');
  // Random adversarial work is opt-in; explicit user requests still run at rate zero.
  const sampleRate = input.sampleRate ?? 0;
  if (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1) {
    throw new RangeError('sampleRate must be between 0 and 1.');
  }
  const maxRandomTargets = input.maxRandomTargets ?? 3;
  if (!Number.isSafeInteger(maxRandomTargets) || maxRandomTargets < 1) {
    throw new RangeError('maxRandomTargets must be a positive integer.');
  }
  const maxMaterialRiskTargets = input.maxMaterialRiskTargets ?? 3;
  if (!Number.isSafeInteger(maxMaterialRiskTargets) || maxMaterialRiskTargets < 1) {
    throw new RangeError('maxMaterialRiskTargets must be a positive integer.');
  }
  const uniqueTargets = new Map<string, ChallengeTargetRef>();
  for (const target of input.targets) {
    if (!target.id.trim()) throw new TypeError('Challenge target ID is required.');
    const key = target.kind + ':' + target.id;
    uniqueTargets.set(key, target);
  }
  const targets = [...uniqueTargets.values()];
  const samplingKey = (input.seed ?? 'fact-check-challenger-v1') + ':' + input.auditId;
  const prompt = input.prompt ?? '';
  const explicit = isChallengeRequested(prompt);
  const disabled = isChallengeDisabled(prompt);
  const candidateKeys = new Set(targets.map((target) => target.kind + ':' + target.id));
  const riskByKey = new Map((input.materialRisks ?? [])
    .filter((risk) => candidateKeys.has(risk.target.kind + ':' + risk.target.id))
    .map((risk) => [risk.target.kind + ':' + risk.target.id, risk]));
  const selectedRiskKeys = new Set([...riskByKey.entries()]
    .sort((a, b) => (a[1].severity === b[1].severity ? 0 : a[1].severity === 'critical' ? -1 : 1)
      || a[0].localeCompare(b[0]))
    .slice(0, maxMaterialRiskTargets)
    .map(([key]) => key));
  const useMaterialRisks = !explicit && !disabled && selectedRiskKeys.size > 0;
  const decisions = targets.map((target) => {
    const key = target.kind + ':' + target.id;
    const risk = riskByKey.get(key);
    const sampleValue = computeChallengeSampleValue(samplingKey, target);
    return {
      target,
      sampleValue,
      selected: explicit || (!disabled && (useMaterialRisks
        ? selectedRiskKeys.has(key)
        : sampleValue < sampleRate)),
      ...(risk ? { riskReason: risk.reason } : {}),
    };
  });
  if (!explicit && !disabled && !useMaterialRisks) {
    const selected = decisions.filter((item) => item.selected)
      .sort((a, b) => a.sampleValue - b.sampleValue)
      .slice(0, maxRandomTargets);
    const selectedKeys = new Set(selected.map((item) => item.target.kind + ':' + item.target.id));
    for (const decision of decisions) decision.selected = selectedKeys.has(decision.target.kind + ':' + decision.target.id);
  }
  const selectedCount = decisions.filter((x) => x.selected).length;
  const trigger: ChallengeTrigger = explicit
    ? 'user_requested'
    : disabled ? 'disabled_by_user'
      : useMaterialRisks ? 'material_risk'
        : selectedCount > 0 ? 'random_sample' : 'not_selected';
  return {
    trigger,
    sampleRate,
    maxRandomTargets,
    ...(trigger === 'material_risk' ? { maxMaterialRiskTargets } : {}),
    samplingKey,
    policyVersion: 'challenger-sampling-v1',
    decidedAt: input.decidedAt ?? new Date().toISOString(),
    decisions,
    reason: explicit
      ? 'The user explicitly requested adversarial review.'
      : disabled
        ? 'The user explicitly disabled Challenger for this audit.'
        : useMaterialRisks
          ? 'Material unresolved risks triggered a deterministic, capped adversarial review.'
          : selectedCount > 0
            ? 'Stable pseudo-random sampling selected targets within the configured cost budget.'
            : 'No target was selected by the configured random sample.',
  };
}

export function challengeQuestionFrontier(questions: ChallengeQuestion[]): ChallengeQuestion[] {
  const byId = new Map(questions.map((question) => [question.id, question]));
  return questions.filter((question) => question.status === 'open'
    && question.prerequisiteIds.every((id) => byId.get(id)?.status === 'answered'
      || byId.get(id)?.status === 'researched'));
}

/** Validate prerequisite references and reject cycles in the challenge decision tree. */
export function validateChallengeQuestionTree(questions: ChallengeQuestion[]): string[] {
  const issues: string[] = [];
  const byId = new Map<string, ChallengeQuestion>();
  for (const question of questions) {
    if (!question.id.trim() || !question.text.trim()) issues.push('question_missing_identity_or_text:' + question.id);
    if (byId.has(question.id)) issues.push('duplicate_question_id:' + question.id);
    byId.set(question.id, question);
  }
  for (const question of questions) {
    for (const prerequisite of question.prerequisiteIds) {
      if (!byId.has(prerequisite)) issues.push('unknown_question_prerequisite:' + question.id + ':' + prerequisite);
      if (prerequisite === question.id) issues.push('question_self_dependency:' + question.id);
    }
    if (question.status === 'answered' && (!question.answer?.trim() || !question.answeredBy?.trim() || !question.answeredAt)) {
      issues.push('answered_question_missing_response:' + question.id);
    }
    if (question.status === 'researched' && (!question.answer?.trim() || !question.answeredAt)) {
      issues.push('researched_question_missing_result:' + question.id);
    }
    if (question.status === 'deferred' && !question.deferredReason?.trim()) {
      issues.push('deferred_question_missing_reason:' + question.id);
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      issues.push('question_dependency_cycle:' + id);
      return;
    }
    visiting.add(id);
    for (const prerequisite of byId.get(id)?.prerequisiteIds ?? []) {
      if (byId.has(prerequisite)) visit(prerequisite);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const question of questions) visit(question.id);
  return [...new Set(issues)];
}
