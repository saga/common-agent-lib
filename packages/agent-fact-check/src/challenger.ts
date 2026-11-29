import type { AssessmentActor } from './index.js';
import type {
  Claim, ClaimEvidenceLink, EvidencePassage, EvidenceSource,
} from './index.js';
import type { AuditAssumption, RelationAssertion, RelationEvidenceLink, ReasoningIssue } from './audit.js';
import type { TrustSourceSnapshot } from './trust-sources.js';

export type ChallengeTrigger = 'user_requested' | 'random_sample' | 'not_selected' | 'disabled_by_user';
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
}

export interface ChallengerSelection {
  trigger: ChallengeTrigger;
  sampleRate: number;
  maxRandomTargets: number;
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

const CERTAINTY_CLAIM = /(?:\b(?:always|never|impossible|guaranteed|unquestionable|undeniable|without doubt|certain|certainly|definitely|absolutely|obviously|surely|cannot be wrong|must prove|proves)\b|绝对|绝对正确|必然|肯定|肯定正确|无疑|毋庸置疑|毋容置疑|永远|从不|必定|毫无疑问|证明了)/i;
const EXPERT_CLAIM = /(?:\b(?:expert|professor|researcher|specialist|analyst|consultant)\b|专家|教授|研究员|专业人士|顾问)/i;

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
    const text = [claim.text, claim.context ?? ''].join(' ');
    const material = claim.priority === 'critical' || claim.priority === 'high'
      || claim.kind === 'causal' || CERTAINTY_CLAIM.test(text)
      || EXPERT_CLAIM.test(text);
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
  for (const relation of input.relationAssertions ?? []) {
    if (relation.claimIds.some((id) => materialClaims.has(id))
      || /(?:cause|caus|导致|造成|引起|促成)/i.test(relation.predicate)) {
      add({ kind: 'relation_assertion', id: relation.id, label: relation.subject + ' ' + relation.predicate + ' ' + relation.object });
    }
  }
  for (const assumption of input.assumptions ?? []) {
    if (assumption.status === 'active') {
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
    ...input.evidenceLinks.map((link) => link.evidencePassageId),
    ...(input.relationEvidenceLinks ?? []).map((link) => link.evidencePassageId),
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

const EXPLICIT_CHALLENGE = /(?:挑战|质疑|反证|反驳|压力测试|找漏洞|挑错|grill(?:ing)?|challenge(?:r)?|stress[- ]?test|falsif(?:y|ication)|red[- ]?team|devil['’]?s advocate)/i;
const DISABLE_CHALLENGE = /(?:不要|别|不做|不需要|无需|不启用|不进行|不执行|不开展|不再|不).{0,10}(?:挑战|质疑|反证|挑战者)|\b(?:no|skip|disable|turn off)\s+(?:the\s+)?(?:challenger|challenge|grilling)\b|\b(?:do not|don't)\s+(?:run|use|start|perform)\s+(?:the\s+)?(?:challenger|challenge|grilling)\b/i;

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
 * supplied target; random sampling is capped to control verification cost.
 */
export function selectChallengeTargets(input: {
  auditId: string;
  prompt?: string;
  targets: ChallengeTargetRef[];
  sampleRate?: number;
  seed?: string;
  maxRandomTargets?: number;
  decidedAt?: string;
}): ChallengerSelection {
  if (!input.auditId.trim()) throw new TypeError('auditId is required.');
  const sampleRate = input.sampleRate ?? 0.1;
  if (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1) {
    throw new RangeError('sampleRate must be between 0 and 1.');
  }
  const maxRandomTargets = input.maxRandomTargets ?? 3;
  if (!Number.isSafeInteger(maxRandomTargets) || maxRandomTargets < 1) {
    throw new RangeError('maxRandomTargets must be a positive integer.');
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
  const decisions = targets.map((target) => {
    const sampleValue = computeChallengeSampleValue(samplingKey, target);
    return {
      target,
      sampleValue,
      selected: explicit || (!disabled && sampleValue < sampleRate),
    };
  });
  if (!explicit && !disabled) {
    const selected = decisions.filter((item) => item.selected)
      .sort((a, b) => a.sampleValue - b.sampleValue)
      .slice(0, maxRandomTargets);
    const selectedKeys = new Set(selected.map((item) => item.target.kind + ':' + item.target.id));
    for (const decision of decisions) {
      decision.selected = selectedKeys.has(decision.target.kind + ':' + decision.target.id);
    }
  }
  const selectedCount = decisions.filter((x) => x.selected).length;
  const trigger: ChallengeTrigger = explicit
    ? 'user_requested'
    : disabled ? 'disabled_by_user'
      : selectedCount > 0 ? 'random_sample' : 'not_selected';
  return {
    trigger,
    sampleRate,
    maxRandomTargets,
    samplingKey,
    policyVersion: 'challenger-sampling-v1',
    decidedAt: input.decidedAt ?? new Date().toISOString(),
    decisions,
    reason: explicit
      ? 'The user explicitly requested adversarial review.'
      : disabled
        ? 'The user explicitly disabled Challenger for this audit.'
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
