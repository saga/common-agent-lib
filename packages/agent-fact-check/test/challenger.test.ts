import assert from 'node:assert/strict';
import test from 'node:test';
import {
  challengeQuestionFrontier,
  collectChallengeCandidates,
  collectMaterialChallengeRisks,
  isChallengeRequested,
  selectChallengeTargets,
  validateChallengeQuestionTree,
  type ChallengeQuestion,
} from '../src/index.js';

const targets = [
  { kind: 'trust_source' as const, id: 'trusted-spec', label: 'Vendor specification' },
  { kind: 'claim' as const, id: 'claim-1', label: 'The product is always safe' },
  { kind: 'assumption' as const, id: 'assumption-1', label: 'The workload is representative' },
];

test('explicit challenge prompts activate all supplied targets even when random sampling is disabled', () => {
  const result = selectChallengeTargets({
    auditId: 'audit-explicit',
    prompt: '请挑战这些 trust sources 和关键假设，尝试找反证。',
    targets,
    sampleRate: 0,
  });
  assert.equal(isChallengeRequested('please stress-test and falsify this claim'), true);
  assert.equal(result.trigger, 'user_requested');
  assert.equal(result.decisions.every((item) => item.selected), true);
});

test('explicit opt-out overrides challenge keywords', () => {
  assert.equal(isChallengeRequested('不要挑战这个结论，先按普通核查流程走。'), false);
  assert.equal(isChallengeRequested('skip the challenger for this run'), false);
  assert.equal(isChallengeRequested("don't run the challenger"), false);
  assert.equal(isChallengeRequested('do not challenge this claim'), false);
  const disabled = selectChallengeTargets({ auditId: 'audit-disabled', prompt: '不要挑战这次核查', targets, sampleRate: 1 });
  assert.equal(disabled.trigger, 'disabled_by_user');
  assert.equal(disabled.decisions.every((x) => !x.selected), true);
  const disabledEnglish = selectChallengeTargets({ auditId: 'audit-disabled-en', prompt: 'do not challenge this claim', targets, sampleRate: 1 });
  assert.equal(disabledEnglish.trigger, 'disabled_by_user');
  assert.equal(disabledEnglish.decisions.every((x) => !x.selected), true);
});

test('random sampling is stable, configurable and capped', () => {
  const input = {
    auditId: 'audit-random-1',
    targets,
    sampleRate: 1,
    maxRandomTargets: 2,
    seed: 'test-seed',
    decidedAt: '2026-11-29T12:00:00Z',
  };
  const first = selectChallengeTargets(input);
  const second = selectChallengeTargets(input);
  assert.equal(first.trigger, 'random_sample');
  assert.deepEqual(first.decisions, second.decisions);
  assert.equal(first.decisions.filter((item) => item.selected).length, 2);
  assert.equal(selectChallengeTargets({ ...input, sampleRate: 0 }).trigger, 'not_selected');
});

test('challenge question frontier contains only currently answerable questions', () => {
  const questions: ChallengeQuestion[] = [{
    id: 'q1', kind: 'fact', text: 'Does the original source still say this?', prerequisiteIds: [],
    status: 'open',
  }, {
    id: 'q2', kind: 'assumption', text: 'Does the conclusion depend on this scope assumption?',
    prerequisiteIds: ['q1'], status: 'open',
  }, {
    id: 'q3', kind: 'decision', text: 'Should this assumption be retained?',
    prerequisiteIds: ['q2'], recommendedAnswer: 'Retain only for the stated scope.', status: 'open',
  }];
  assert.deepEqual(challengeQuestionFrontier(questions).map((question) => question.id), ['q1']);

  questions[0] = {
    ...questions[0], status: 'researched', answer: 'The original document still contains the clause.',
    answeredAt: '2026-11-29T12:00:00Z',
  };
  assert.deepEqual(challengeQuestionFrontier(questions).map((question) => question.id), ['q2']);

  questions[1] = {
    ...questions[1], status: 'answered', answer: 'Yes, only for US customers.',
    answeredBy: 'human-reviewer', answeredAt: '2026-11-29T12:01:00Z',
  };
  assert.deepEqual(challengeQuestionFrontier(questions).map((question) => question.id), ['q3']);
});

test('rejects cyclic challenge decision trees and incomplete human answers', () => {
  const cyclic: ChallengeQuestion[] = [
    { id: 'q1', kind: 'fact', text: 'Question one', prerequisiteIds: ['q2'], status: 'open' },
    { id: 'q2', kind: 'decision', text: 'Question two', prerequisiteIds: ['q1'], status: 'open' },
  ];
  assert.ok(validateChallengeQuestionTree(cyclic).some((issue) => issue.startsWith('question_dependency_cycle')));
  const unanswered: ChallengeQuestion[] = [{
    id: 'q1', kind: 'decision', text: 'Choose an option', prerequisiteIds: [],
    status: 'answered', answer: 'yes',
  }];
  assert.ok(validateChallengeQuestionTree(unanswered).includes('answered_question_missing_response:q1'));
});

test('derives candidates from consequential Claims, linked assumptions and sources actually used', () => {
  const claim = (id: string, text: string, kind: 'technical' | 'causal' = 'technical', priority: 'normal' | 'high' = 'normal') => ({
    id,
    document: { documentId: 'doc-1', title: 'Test' },
    text,
    kind,
    priority,
    checkability: 'high' as const,
    location: { quote: text },
    entities: [],
    citationMarkers: [],
  });
  const trustSnapshot = {
    id: 'trusted-regulation', title: 'Reviewed regulation', contentHash: 'sha256:' + 'a'.repeat(64),
    metadataHash: 'sha256:' + 'b'.repeat(64), sizeBytes: 100, originalFileName: 'regulation.pdf',
    mediaType: 'application/pdf', sourceKind: 'regulatory' as const, isPrimarySource: true,
    acquiredAt: '2026-01-01T00:00:00.000Z', tags: [], scope: [], derivedFrom: [],
    reviewRevision: 1, reviewStatus: 'approved' as const, reviewerKind: 'human' as const,
    trustLevel: 'unquestionable' as const, reviewedBy: 'human', reviewedAt: '2026-01-02T00:00:00.000Z',
    reviewRationale: 'Reviewed.',
  };
  const candidates = collectChallengeCandidates({
    claims: [
      claim('claim-certainty', 'This configuration is absolutely guaranteed to work.'),
      claim('claim-causal', 'Configuration A causes the improvement.', 'causal'),
      claim('claim-low', 'The page contains a heading.'),
      claim('claim-expert', 'An expert says the system cannot fail.'),
      claim('claim-high', 'The release is available worldwide.', 'technical', 'high'),
    ],
    relationAssertions: [{
      id: 'relation-cause', subject: 'A', predicate: 'causes', object: 'B',
      sourceDocumentId: 'doc-1', chunkId: 'block-1', claimIds: ['claim-causal'], sourceQuote: 'Configuration A causes the improvement.',
    }],
    assumptions: [{
      id: 'axiom-1', text: 'Assume the workload is representative.', kind: 'axiom',
      sourceClaimIds: ['claim-causal'], status: 'active',
    }, {
      id: 'axiom-rejected', text: 'An obsolete assumption.', kind: 'axiom',
      sourceClaimIds: [], status: 'rejected',
    }],
    trustedSources: [trustSnapshot],
    sources: [{
      id: 'trusted-source-record', title: 'Reviewed regulation', uri: 'trust-source://trusted-regulation',
      sourceKind: 'regulatory', isPrimarySource: true, accessedAt: '2026-01-03T00:00:00.000Z',
      derivedFrom: [], contentHash: trustSnapshot.contentHash,
      trustSourceRef: { id: trustSnapshot.id, contentHash: trustSnapshot.contentHash, reviewRevision: 1, metadataHash: trustSnapshot.metadataHash },
    }],
    passages: [{ id: 'passage-trusted', sourceId: 'trusted-source-record', text: 'Relevant regulation.' }],
    evidenceLinks: [{
      claimId: 'claim-causal', evidencePassageId: 'passage-trusted',
      relation: 'qualifies', rationale: 'Scope qualification.', directness: 'direct',
    }],
  });
  const keys = candidates.map((target) => target.kind + ':' + target.id);
  assert.equal(keys.includes('claim:claim-certainty'), false);
  assert.ok(keys.includes('claim:claim-causal'));
  assert.equal(keys.includes('claim:claim-expert'), false);
  assert.ok(keys.includes('claim:claim-high'));
  assert.ok(keys.includes('relation_assertion:relation-cause'));
  assert.ok(keys.includes('assumption:axiom-1'));
  assert.ok(keys.includes('trust_source:trusted-regulation'));
  assert.equal(keys.includes('claim:claim-low'), false);
  assert.equal(keys.includes('assumption:axiom-rejected'), false);
});


test('adds material suspected or substantiated reasoning issues to Challenger candidates', () => {
  const candidates = collectChallengeCandidates({
    claims: [],
    sources: [],
    passages: [],
    evidenceLinks: [],
    reasoningIssues: [{
      id: 'reasoning-causal-1',
      claimId: 'claim-1',
      argumentAnalysisId: 'argument-1',
      family: 'inferential',
      kind: 'false_cause',
      status: 'suspected',
      materiality: 'high',
      description: 'A before/after comparison is presented as causal proof.',
      rationale: 'Other changes during the period have not been ruled out.',
      evidencePassageIds: [],
      searchIds: [],
      recommendedChecks: ['Look for a control group.', 'Check alternative explanations.'],
      actor: { kind: 'agent', id: 'reviewer', name: 'Reasoning Reviewer' },
      assessedAt: '2026-11-29T12:00:00Z',
    }],
  });
  assert.ok(candidates.some((target) => target.kind === 'reasoning_issue' && target.id === 'reasoning-causal-1'));
});


test('automatically challenges unresolved critical causal Claims', () => {
  const causalClaim = {
    id: 'claim-sap-ai-cause',
    document: { documentId: 'doc-sap', title: 'SAP restructuring report' },
    text: 'AI automation directly caused the reported 10,000 job cuts.',
    kind: 'causal' as const,
    priority: 'critical' as const,
    checkability: 'medium' as const,
    location: { quote: 'AI automation directly caused the reported 10,000 job cuts.' },
    entities: ['SAP', 'AI'], citationMarkers: [],
  };
  const input = {
    claims: [causalClaim],
    sources: [],
    passages: [],
    evidenceLinks: [],
    claimRecords: [{
      claimId: causalClaim.id, blockIds: ['block-1'], status: 'completed' as const,
      counterEvidenceSearchRequired: true,
    }],
    assessments: [{
      id: 'assessment-ai-cause', claimId: causalClaim.id, verdict: 'unverifiable' as const,
      summary: 'No evidence ties AI automation to the full reported number.',
      reasoning: 'The CFO described potential productivity effects but no role-level plan.',
      evidencePassageIds: [], limitations: ['No specific mapping to the reported job total.'],
      checkedAt: '2026-11-29T12:00:00Z', mode: 'current' as const,
      confidence: 'medium' as const,
    }],
  };
  const risks = collectMaterialChallengeRisks(input);
  assert.equal(risks.length, 1);
  const candidates = collectChallengeCandidates(input);
  const selection = selectChallengeTargets({
    auditId: 'audit-sap-risk', targets: candidates, materialRisks: risks,
    sampleRate: 0, decidedAt: '2026-11-29T12:05:00Z',
  });
  assert.equal(selection.trigger, 'material_risk');
  assert.equal(selection.decisions.filter((item) => item.selected).length, 1);
  assert.match(selection.decisions[0].riskReason ?? '', /alternative explanations/);
});

test('explicit opt-out overrides automatic material-risk selection', () => {
  const target = { kind: 'claim' as const, id: 'claim-risk' };
  const selection = selectChallengeTargets({
    auditId: 'audit-risk-disabled', prompt: '不要挑战这次核查', targets: [target],
    materialRisks: [{ target, severity: 'critical', reason: 'Conflicting evidence.' }],
    sampleRate: 1,
  });
  assert.equal(selection.trigger, 'disabled_by_user');
  assert.equal(selection.decisions[0].selected, false);
});

test('does not select random Challenger targets unless the host opts in', () => {
  const result = selectChallengeTargets({
    auditId: 'audit-default-off',
    prompt: 'verify this report',
    targets: [{ kind: 'claim', id: 'claim-1', label: 'A normal claim' }],
  });
  assert.equal(result.trigger, 'not_selected');
  assert.equal(result.sampleRate, 0);
  assert.equal(result.decisions.some((item) => item.selected), false);
});
