import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateAuditLedger,
  computeTrustSourceSnapshotHash,
  computeChallengeSampleValue,
  type AuditLedger,
  type Claim,
  type VerificationAssessment,
} from '../src/index.js';

const claim: Claim = {
  id: 'claim-1',
  document: { documentId: 'doc-1', title: 'Example report', contentHash: 'sha256:doc' },
  text: 'Revenue increased by 20%.',
  kind: 'financial',
  priority: 'critical',
  checkability: 'high',
  location: { paragraph: 1, quote: 'Revenue increased by 20%.' },
  entities: ['Example Corp'],
  citationMarkers: [],
};
const assessment: VerificationAssessment = {
  id: 'assessment-1',
  claimId: 'claim-1',
  verdict: 'supported',
  summary: 'The inspected filing supports the reported increase.',
  reasoning: 'The reported figures reconcile with the filing.',
  evidencePassageIds: ['passage-1'],
  limitations: [],
  checkedAt: '2026-11-29T12:00:00Z',
  mode: 'historical',
  confidence: 'high',
  actor: { kind: 'agent', id: 'fact-check-reviewer-v1', name: 'Fact Check Reviewer', provider: 'copilot-sdk', model: 'configured-model', promptVersion: 'assessment-v1' },
};
const claimCredibilityRating = {
  id: 'credibility-claim-1', targetKind: 'claim' as const, targetId: 'claim-1', level: 'high' as const,
  dimensions: {
    sourceQuality: 'very_high' as const, evidenceDirectness: 'very_high' as const,
    independence: 'moderate' as const, consistency: 'high' as const,
    temporalRelevance: 'very_high' as const, scopeMatch: 'high' as const,
  },
  rationale: 'The inspected primary filing directly supports this metric and period; independent corroboration is limited.',
  supportingPassageIds: ['passage-1'], contradictingPassageIds: [], searchRecordIds: ['search-counter-1'],
  actor: { kind: 'agent' as const, id: 'claim-reviewer', name: 'Claim Reviewer' },
  assessedAt: '2026-11-29T12:00:00Z', rubricVersion: '1.0',
  interpretation: 'evidence_strength_not_truth_probability' as const,
};

function baseLedger(): AuditLedger {
  return {
    schemaVersion: 1,
    auditId: 'audit-1',
    document: {
      document: { documentId: 'doc-1', title: 'Example report' },
      inputMode: 'document',
      contentHash: 'sha256:doc',
      capturedAt: '2026-11-29T11:00:00Z',
      artifactId: 'original-document',
    },
    artifacts: [{
      id: 'original-document',
      role: 'original_document',
      uri: 's3://fact-check/audit-1/original.pdf',
      contentHash: 'sha256:doc',
      capturedAt: '2026-11-29T11:00:00Z',
      storageProvider: 's3',
      versionId: 'version-1',
    }, {
      id: 'graph-snapshot', role: 'graph_snapshot',
      uri: 's3://fact-check/audit-1/graph.json', contentHash: 'sha256:graph',
      capturedAt: '2026-11-29T11:45:00Z', storageProvider: 's3', versionId: 'graph-v1',
    }, {
      id: 'source-capture-1', role: 'source_capture',
      uri: 's3://fact-check/audit-1/source-1.txt', contentHash: 'sha256:source-1',
      capturedAt: '2026-11-29T11:30:00Z', storageProvider: 's3', versionId: 'source-v1',
    }],
    blocks: [{
      id: 'block-1', kind: 'paragraph', locator: 'page 1, paragraph 1',
      disposition: 'claim', claimIds: ['claim-1'],
    }],
    claims: [structuredClone(claim)],
    claimRecords: [{
      claimId: 'claim-1', blockIds: ['block-1'], status: 'completed',
      counterEvidenceSearchRequired: false,
    }],
    searches: [{ id: 'search-counter-1', claimIds: ['claim-1'], query: 'Example Corp revenue decrease correction', surface: 'web', intent: 'counter', searchedAt: '2026-11-29T11:20:00Z', status: 'completed', resultSourceIds: ['source-1'] }],
    sources: [{
      id: 'source-1', title: 'Annual filing', uri: 'https://example.org/filing',
      sourceKind: 'audited_financial', accessedAt: '2026-11-29T11:30:00Z',
      isPrimarySource: true, derivedFrom: [], lineageStatus: 'verified_independent',
      discoveredBySearchIds: ['search-counter-1'], contentHash: 'sha256:source-1',
      artifactId: 'source-capture-1',
    }],
    passages: [{
      id: 'passage-1', sourceId: 'source-1',
      text: 'Revenue increased from 100 to 120 million.',
      location: { page: 10, quote: 'Revenue increased from 100 to 120 million.' },
    }],
    evidenceLinks: [{
      claimId: 'claim-1', evidencePassageId: 'passage-1',
      relation: 'supports', rationale: 'The values reconcile.',
      directness: 'direct',
    }],
    citations: [],
    numericChecks: [{
      id: 'numeric-1', claimId: 'claim-1', name: 'Revenue growth',
      operation: 'percentage_change',
      reportedValue: 0.2, calculatedValue: 0.2, formula: '(current-previous)/previous',
      inputs: { previous: 100, current: 120 }, passed: true,
    }],
    credibilityRatings: [structuredClone(claimCredibilityRating)],
    challengeSelection: {
      trigger: 'not_selected', sampleRate: 0, maxRandomTargets: 3, samplingKey: 'test-seed:audit-1',
      policyVersion: 'challenger-sampling-v1', decidedAt: '2026-11-29T12:00:00Z',
      decisions: [], reason: 'No challenge target was selected in this base fixture.',
    },
    assessments: [structuredClone(assessment)],
    status: 'completed',
    createdAt: '2026-11-29T11:00:00Z',
    completedAt: '2026-11-29T12:00:00Z',
  };
}

test('accepts a complete traceable audit ledger', () => {
  const result = validateAuditLedger(baseLedger());
  assert.equal(result.valid, true, JSON.stringify(result.issues));
  assert.equal(result.summary.completedClaims, 1);
});

test('rejects claims that are not mapped to document content', () => {
  const ledger = baseLedger();
  ledger.blocks[0].claimIds = [];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'missing_block_coverage'));
});

test('requires a reason when content is excluded or unreadable', () => {
  const ledger = baseLedger();
  ledger.blocks[0].disposition = 'excluded';
  ledger.blocks[0].claimIds = [];
  ledger.blocks[0].exclusionReason = '';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'missing_exclusion_reason'));
});

test('does not allow a completed claim without an assessment', () => {
  const ledger = baseLedger();
  ledger.assessments = [];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'completed_without_assessment'));
});

test('does not treat absence of evidence as contradiction', () => {
  const ledger = baseLedger();
  ledger.claimRecords[0].status = 'no_relevant_evidence';
  ledger.assessments[0].verdict = 'contradicted';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'invalid_no_evidence_verdict'));
});

test('requires counter-evidence search for high-priority claims when configured', () => {
  const ledger = baseLedger();
  ledger.searches[0].status = 'skipped';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'missing_counter_search'));
});

test('does not allow citation support to be asserted from a blocked source', () => {
  const ledger = baseLedger();
  ledger.claims[0].citationMarkers = ['[1]'];
  ledger.citations = [{
    id: 'citation-1', claimId: 'claim-1', marker: '[1]', sourceId: 'source-1',
    resolution: 'resolved', identity: 'exact_match', access: 'blocked',
    integrity: 'unknown', locator: 'unavailable', support: 'supports',
    inspectedPassageIds: [],
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'citation_access_overstated'));
  assert.ok(result.issues.some((x) => x.code === 'citation_support_without_passage'));
});

test('requires calculation inputs and formula to be retained', () => {
  const ledger = baseLedger();
  ledger.numericChecks[0].inputs = {};
  ledger.numericChecks[0].formula = '';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'numeric_check_missing_inputs'));
  assert.ok(result.issues.some((x) => x.code === 'numeric_check_invalid'));
});

test('keeps partial audits visibly partial', () => {
  const ledger = baseLedger();
  ledger.status = 'partial';
  ledger.completedAt = undefined;
  ledger.claimRecords[0].status = 'blocked_access';
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true);
  assert.equal(result.summary.openClaims, 1);
});

test('requires assessment evidence to resolve to a linked inspected passage', () => {
  const ledger = baseLedger();
  ledger.assessments[0].evidencePassageIds = ['invented-passage'];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'assessment_unknown_passage'));
});

test('rejects a supported verdict when the only linked evidence contradicts the Claim', () => {
  const ledger = baseLedger();
  ledger.evidenceLinks[0].relation = 'contradicts';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'assessment_verdict_evidence_mismatch'));
});

test('rejects a contradicted verdict when the only linked evidence supports the Claim', () => {
  const ledger = baseLedger();
  ledger.assessments[0].verdict = 'contradicted';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'assessment_verdict_evidence_mismatch'));
});

test('requires explicit reconciliation when both evidence directions accompany a decisive verdict', () => {
  const ledger = baseLedger();
  ledger.passages.push({
    id: 'passage-2', sourceId: 'source-1',
    text: 'A later correction says the prior number was misstated.',
    location: { page: 11, quote: 'A later correction says the prior number was misstated.' },
  });
  ledger.evidenceLinks.push({
    claimId: 'claim-1', evidencePassageId: 'passage-2', relation: 'contradicts',
    rationale: 'The later correction conflicts with the earlier figures.',
    directness: 'direct',
  });
  assert.ok(validateAuditLedger(ledger).issues.some((x) => x.code === 'assessment_conflict_unresolved'));

  ledger.assessments[0].evidenceReconciliation = {
    rationale: 'The correction applies to a different reporting scope.',
    decisiveFactors: ['The correction covers a subsidiary rather than the consolidated group.'],
    opposingPassageIds: ['passage-2'],
  };
  assert.equal(validateAuditLedger(ledger).issues.some((x) => x.code === 'assessment_conflict_unresolved'), false);
});

test('requires immutable snapshots for sources used by completed verdicts', () => {
  const ledger = baseLedger();
  delete ledger.sources[0].artifactId;
  delete ledger.sources[0].contentHash;
  assert.ok(validateAuditLedger(ledger).issues.some((x) => x.code === 'used_source_snapshot_missing'));
});

test('requires search result and source discovery provenance to link in both directions', () => {
  const ledger = baseLedger();
  ledger.sources[0].discoveredBySearchIds = [];
  assert.ok(validateAuditLedger(ledger).issues.some((x) => x.code === 'search_source_link_invalid'));
});

test('does not allow evidence-based verdicts without Claim-Evidence links', () => {
  const ledger = baseLedger();
  ledger.evidenceLinks = [];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'assessment_without_evidence'));
});

test('recomputes numeric pass/fail from values and tolerances', () => {
  const ledger = baseLedger();
  ledger.numericChecks[0].passed = false;
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'numeric_check_result_mismatch'));
});

test('does not mark an audit complete when a document block was unreadable', () => {
  const ledger = baseLedger();
  ledger.blocks.push({
    id: 'block-unreadable', kind: 'table', locator: 'page 2, table 1',
    disposition: 'unreadable', claimIds: [], extractionWarning: 'Table extraction failed.',
  });
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'completed_audit_has_unreadable_blocks'));
});

test('requires a completed search before recording no relevant evidence', () => {
  const ledger = baseLedger();
  ledger.claimRecords[0].status = 'no_relevant_evidence';
  ledger.assessments[0].verdict = 'unverifiable';
  ledger.searches = [];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'no_evidence_without_search'));
});


test('accepts relation assertions when they retain Claim and source provenance', () => {
  const ledger = baseLedger();
  ledger.relationAssertions = [{
    id: 'relation-1',
    subject: 'Example Corp',
    predicate: 'reported_revenue_growth',
    object: '20%',
    sourceDocumentId: 'doc-1',
    chunkId: 'block-1',
    claimIds: ['claim-1'],
    sourceQuote: 'Revenue increased by 20%.',
    sourceLocation: { page: 1, paragraph: 1 },
  }];
  ledger.relationAuditRecords = [{ relationAssertionId: 'relation-1', status: 'completed' }];
  ledger.relationEvidenceLinks = [{
    id: 'relation-evidence-1', relationAssertionId: 'relation-1', evidencePassageId: 'passage-1',
    relation: 'supports', rationale: 'The inspected filing directly supports this relation.', directness: 'direct',
  }];
  ledger.credibilityRatings!.push({
    id: 'credibility-relation-1', targetKind: 'relation_assertion', targetId: 'relation-1', level: 'high',
    dimensions: {
      sourceQuality: 'very_high', evidenceDirectness: 'very_high', independence: 'moderate',
      consistency: 'high', temporalRelevance: 'very_high', scopeMatch: 'high',
    },
    rationale: 'The inspected passage directly supports this relation; independent corroboration is limited.',
    supportingPassageIds: ['passage-1'], contradictingPassageIds: [], searchRecordIds: [],
    actor: { kind: 'agent', id: 'relation-reviewer', name: 'Relation Reviewer' },
    assessedAt: '2026-11-29T12:00:00Z', rubricVersion: '1.0',
    interpretation: 'evidence_strength_not_truth_probability',
  });
  ledger.relationAssessments = [{
    id: 'relation-assessment-1', relationAssertionId: 'relation-1', verdict: 'supported',
    summary: 'Supported.', reasoning: 'A direct passage supports the relation.',
    evidencePassageIds: ['passage-1'], limitations: [], checkedAt: '2026-11-29T12:00:00Z',
    confidence: 'high', actor: { kind: 'agent', id: 'relation-reviewer', name: 'Relation Reviewer' },
  }];
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});

test('rejects relation assertions without valid Claim and source traceability', () => {
  const ledger = baseLedger();
  ledger.relationAssertions = [{
    id: 'relation-1',
    subject: 'Example Corp',
    predicate: 'reported_revenue_growth',
    object: '20%',
    sourceDocumentId: 'another-document',
    chunkId: 'missing-chunk',
    claimIds: ['missing-claim'],
    sourceQuote: 'invented quote',
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'relation_assertion_unknown_claim'));
  assert.ok(result.issues.some((x) => x.code === 'relation_assertion_source_mismatch'));
});

test('rejects relation assertions whose quote is not present in the Claim', () => {
  const ledger = baseLedger();
  ledger.relationAssertions = [{
    id: 'relation-1',
    subject: 'Example Corp',
    predicate: 'reported_revenue_growth',
    object: '20%',
    sourceDocumentId: 'doc-1',
    chunkId: 'block-1',
    claimIds: ['claim-1'],
    sourceQuote: 'The company doubled its revenue.',
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'relation_assertion_quote_mismatch'));
});


test('links inspected evidence directly to a relation assertion', () => {
  const ledger = baseLedger();
  ledger.relationAssertions = [{
    id: 'relation-1',
    subject: 'Example Corp',
    predicate: 'reported_revenue_growth',
    object: '20%',
    sourceDocumentId: 'doc-1',
    chunkId: 'block-1',
    claimIds: ['claim-1'],
    sourceQuote: 'Revenue increased by 20%.',
  }];
  ledger.relationEvidenceLinks = [{
    id: 'relation-evidence-1',
    relationAssertionId: 'relation-1',
    evidencePassageId: 'passage-1',
    relation: 'supports',
    rationale: 'The filing reports the matching revenue figures.',
    directness: 'direct',
  }];
  ledger.relationAuditRecords = [{ relationAssertionId: 'relation-1', status: 'completed' }];
  ledger.relationAssessments = [{
    id: 'relation-assessment-1', relationAssertionId: 'relation-1', verdict: 'supported',
    summary: 'Supported.', reasoning: 'Direct passage.', evidencePassageIds: ['passage-1'],
    limitations: [], checkedAt: '2026-11-29T12:00:00Z', confidence: 'high',
    actor: { kind: 'agent', id: 'relation-reviewer', name: 'Relation Reviewer' },
  }];
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});

test('rejects relation evidence links to missing assertions or passages', () => {
  const ledger = baseLedger();
  ledger.relationEvidenceLinks = [{
    id: 'relation-evidence-1',
    relationAssertionId: 'missing-relation',
    evidencePassageId: 'missing-passage',
    relation: 'supports',
    rationale: 'Not traceable.',
    directness: 'direct',
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'relation_evidence_unknown_assertion'));
  assert.ok(result.issues.some((x) => x.code === 'relation_evidence_unknown_passage'));
});


test('records who rated Claim credibility and the exact evidence basis', () => {
  const ledger = baseLedger();
  ledger.credibilityRatings = [{
    id: 'cred-1',
    targetKind: 'claim',
    targetId: 'claim-1',
    level: 'high',
    dimensions: {
      sourceQuality: 'very_high',
      evidenceDirectness: 'very_high',
      independence: 'moderate',
      consistency: 'high',
      temporalRelevance: 'very_high',
      scopeMatch: 'high',
    },
    rationale: 'A primary audited filing directly supports the stated period and metric; independent corroboration is limited.',
    supportingPassageIds: ['passage-1'],
    contradictingPassageIds: [],
    searchRecordIds: ['search-counter-1'],
    actor: {
      kind: 'agent',
      id: 'claim-reviewer-v2',
      name: 'Claim Evidence Reviewer',
      provider: 'copilot-sdk',
      model: 'configured-model',
      promptVersion: 'credibility-rubric-1',
    },
    assessedAt: '2026-11-29T12:00:00Z',
    rubricVersion: '1.0',
    interpretation: 'evidence_strength_not_truth_probability',
  }];
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});

test('rejects credibility ratings with no attributable reviewer or traceable basis', () => {
  const ledger = baseLedger();
  ledger.credibilityRatings = [{
    id: 'cred-1',
    targetKind: 'claim',
    targetId: 'claim-1',
    level: 'high',
    dimensions: {
      sourceQuality: 'high', evidenceDirectness: 'high', independence: 'high',
      consistency: 'high', temporalRelevance: 'high', scopeMatch: 'high',
    },
    rationale: '',
    supportingPassageIds: ['missing-passage'],
    contradictingPassageIds: [],
    searchRecordIds: [],
    actor: { kind: 'model', id: '', name: '', provider: '', model: '' },
    assessedAt: '2026-11-29T12:00:00Z',
    rubricVersion: '',
    interpretation: 'evidence_strength_not_truth_probability',
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'credibility_missing_actor'));
  assert.ok(result.issues.some((x) => x.code === 'credibility_missing_rationale'));
  assert.ok(result.issues.some((x) => x.code === 'credibility_unknown_passage'));
});

test('records entity identity resolution separately from entity truth', () => {
  const ledger = baseLedger();
  ledger.entityIdentityAssessments = [{
    id: 'entity-identity-1',
    canonicalName: 'Example Corp',
    entityType: 'ORGANIZATION',
    aliases: ['Example Corporation', 'Example Corp'],
    sourceMentionRefs: ['doc-1:block-1:mention-1'],
    graphArtifactId: 'graph-snapshot',
    status: 'resolved',
    rationale: 'The filing identifies both names as the same legal entity.',
    actor: {
      kind: 'model', id: 'entity-resolver-v1', name: 'Entity Resolver',
      provider: 'anthropic', model: 'claude-sonnet-5-5', promptVersion: 'entity-resolution-1',
    },
    assessedAt: '2026-11-29T11:45:00Z',
    evidencePassageIds: ['passage-1'],
  }];
  ledger.credibilityRatings!.push({
    id: 'entity-cred-1', targetKind: 'entity_identity', targetId: 'entity-identity-1',
    level: 'high',
    dimensions: {
      sourceQuality: 'high', evidenceDirectness: 'high', independence: 'moderate',
      consistency: 'high', temporalRelevance: 'high', scopeMatch: 'high',
    },
    rationale: 'Primary filing supports the identity match.',
    supportingPassageIds: ['passage-1'], contradictingPassageIds: [],
    searchRecordIds: [],
    actor: { kind: 'agent', id: 'entity-reviewer', name: 'Entity Reviewer' },
    assessedAt: '2026-11-29T11:46:00Z', rubricVersion: '1.0',
    interpretation: 'evidence_strength_not_truth_probability',
  });
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});


test('includes worker inputs, model identity and outputs in the audit ledger', () => {
  const ledger = baseLedger();
  ledger.workPlan = {
    schemaVersion: 1,
    auditId: 'audit-1',
    workItems: [{
      id: 'audit-1:claim_verify:claim-1',
      auditId: 'audit-1',
      kind: 'claim_verify',
      subjectId: 'claim-1',
      inputs: [{ id: 'claim-1', kind: 'claim', contentHash: 'claim-hash' }],
      sharedContextRefs: [],
      isolation: { siblingOutputsVisible: false, mutableSharedMemory: false },
      dependsOn: [],
      createdAt: '2026-11-29T11:00:00Z',
    }],
  };
  ledger.artifacts!.push({
    id: 'result-1', role: 'worker_output', uri: 's3://fact-check/audit-1/worker/result.json',
    contentHash: 'result-hash', capturedAt: '2026-11-29T11:20:00Z',
  });
  ledger.workExecutions = [{
    workItemId: 'audit-1:claim_verify:claim-1',
    worker: {
      actorId: 'claim-agent-1', actorName: 'Claim verifier', actorKind: 'agent',
      provider: 'copilot-sdk', model: 'configured-model', promptVersion: 'claim-check-v1',
    },
    startedAt: '2026-11-29T11:10:00Z',
    completedAt: '2026-11-29T11:20:00Z',
    status: 'completed',
    inputHashes: { 'claim-1': 'claim-hash' },
    outputRefs: [{ id: 'result-1', kind: 'worker_output', contentHash: 'result-hash' }],
  }];
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});

test('rejects worker outputs produced from changed inputs', () => {
  const ledger = baseLedger();
  ledger.workPlan = {
    schemaVersion: 1,
    auditId: 'audit-1',
    workItems: [{
      id: 'work-1', auditId: 'audit-1', kind: 'claim_verify',
      subjectId: 'claim-1',
      inputs: [{ id: 'claim-1', kind: 'claim', contentHash: 'expected' }],
      sharedContextRefs: [],
      isolation: { siblingOutputsVisible: false, mutableSharedMemory: false },
      dependsOn: [], createdAt: '2026-11-29T11:00:00Z',
    }],
  };
  ledger.workExecutions = [{
    workItemId: 'work-1',
    worker: { actorId: 'agent', actorName: 'Agent', actorKind: 'agent' },
    startedAt: '2026-11-29T11:00:00Z',
    completedAt: '2026-11-29T11:10:00Z',
    status: 'completed',
    inputHashes: { 'claim-1': 'changed' },
    outputRefs: [{ id: 'out', kind: 'evidence', contentHash: 'out-hash' }],
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'work_execution_invalid'));
});


test('requires an immutable original document artifact for completed audits', () => {
  const ledger = baseLedger();
  delete ledger.document.artifactId;
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'completed_audit_missing_original_artifact'));
});

test('rejects document artifact references whose content hash changed', () => {
  const ledger = baseLedger();
  ledger.artifacts![0].contentHash = 'sha256:other';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'document_artifact_hash_mismatch'));
});


test('does not complete an audit while relation verification is open', () => {
  const ledger = baseLedger();
  ledger.relationAssertions = [{
    id: 'relation-open', subject: 'A', predicate: 'owns', object: 'B',
    sourceDocumentId: 'doc-1', chunkId: 'block-1', claimIds: ['claim-1'],
    sourceQuote: 'Revenue increased from 100 to 120 million.',
  }];
  ledger.relationAuditRecords = [{ relationAssertionId: 'relation-open', status: 'in_progress' }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'completed_audit_has_open_relations'));
});

test('requires a relation-specific search before marking a relation unverifiable', () => {
  const ledger = baseLedger();
  ledger.relationAssertions = [{
    id: 'relation-unknown', subject: 'A', predicate: 'owns', object: 'B',
    sourceDocumentId: 'doc-1', chunkId: 'block-1', claimIds: ['claim-1'],
    sourceQuote: 'Revenue increased from 100 to 120 million.',
  }];
  ledger.relationAuditRecords = [{ relationAssertionId: 'relation-unknown', status: 'no_relevant_evidence' }];
  ledger.relationAssessments = [{
    id: 'relation-assessment-unknown', relationAssertionId: 'relation-unknown', verdict: 'unverifiable',
    summary: 'Could not verify.', reasoning: 'No relevant evidence was found.',
    evidencePassageIds: [], limitations: ['Search results were inconclusive.'],
    checkedAt: '2026-11-29T12:00:00Z', confidence: 'medium',
    actor: { kind: 'agent', id: 'relation-reviewer', name: 'Relation Reviewer' },
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'relation_no_evidence_without_search'));
});

test('requires all six credibility dimensions', () => {
  const ledger = baseLedger();
  delete (ledger.credibilityRatings![0].dimensions as unknown as Record<string, unknown>).scopeMatch;
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'credibility_missing_dimension' && x.path?.endsWith('.scopeMatch')));
});

test('does not require credibility ratings to complete an otherwise traceable Claim audit', () => {
  const ledger = baseLedger();
  ledger.credibilityRatings = [];
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});

test('accepts a comparative-decision audit input mode', () => {
  const ledger = baseLedger();
  ledger.document.inputMode = 'comparative_decision';
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
});

test('rejects unsupported audit input modes', () => {
  const ledger = baseLedger();
  ledger.document.inputMode = 'unknown' as never;
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((x) => x.code === 'invalid_input_mode'));
});

function attachTrustedSourceChallenge(ledger: AuditLedger): void {
  const trustSourceId = 'trusted-source-1';
  const contentHash = 'sha256:' + 'a'.repeat(64);
  const snapshot = {
    id: trustSourceId,
    title: 'Human-reviewed source',
    originalUrl: 'https://example.org/authoritative-source',
    author: 'Original author',
    publisher: 'Original publisher',
    originalPublishedAt: '2026-01-01T00:00:00.000Z',
    acquiredAt: '2026-02-01T00:00:00.000Z',
    originalFileName: 'source.pdf',
    mediaType: 'application/pdf',
    sourceKind: 'regulatory',
    isPrimarySource: true,
    tags: ['official'],
    scope: ['US'],
    derivedFrom: [],
    contentHash,
    sizeBytes: 100,
    reviewRevision: 1,
    reviewStatus: 'approved',
    reviewerKind: 'human',
    trustLevel: 'unquestionable',
    reviewedBy: 'human-reviewer',
    reviewedAt: '2026-02-02T00:00:00.000Z',
    reviewRationale: 'The human reviewer inspected the original publication and its scope.',
  };
  const metadataHash = computeTrustSourceSnapshotHash(snapshot);
  ledger.trustedSources = [{ ...snapshot, metadataHash }];
  ledger.artifacts!.push({
    id: 'trusted-source-capture', role: 'source_capture',
    uri: 'file:///fact-check/artifacts/trusted-source-capture', contentHash,
    capturedAt: '2026-02-02T00:00:00.000Z', storageProvider: 'test-fixture', versionId: 'source-revision-1',
  });
  ledger.sources.push({
    id: 'trusted-evidence-source',
    title: 'Human-reviewed source',
    uri: 'https://example.org/authoritative-source',
    publisher: 'Original publisher',
    authors: ['Original author'],
    sourceKind: 'regulatory',
    publishedAt: '2026-01-01T00:00:00.000Z',
    accessedAt: '2026-02-02T00:00:00.000Z',
    contentHash,
    artifactId: 'trusted-source-capture',
    isPrimarySource: true,
    derivedFrom: [],
    trustSourceRef: { id: trustSourceId, contentHash, reviewRevision: 1, metadataHash },
  });
  ledger.passages.push({
    id: 'trusted-source-passage',
    sourceId: 'trusted-evidence-source',
    text: 'The inspected source passage.',
    location: { page: 1, quote: 'The inspected source passage.' },
  });
  ledger.evidenceLinks.push({
    claimId: 'claim-1', evidencePassageId: 'trusted-source-passage',
    relation: 'qualifies', rationale: 'The passage narrows the claim scope.', directness: 'direct',
  });
  ledger.searches[0].trustSourceIds = [trustSourceId];
  ledger.challengeSelection = {
    trigger: 'random_sample',
    sampleRate: 1,
    maxRandomTargets: 3,
    samplingKey: 'test-seed:audit-1',
    policyVersion: 'challenger-sampling-v1',
    decidedAt: '2026-11-29T12:00:00Z',
    decisions: [{ target: { kind: 'trust_source', id: trustSourceId }, selected: true, sampleValue: computeChallengeSampleValue('test-seed:audit-1', { kind: 'trust_source', id: trustSourceId }) }],
    reason: 'Stable random sample selected one trusted source.',
  };
  ledger.challenges = [{
    id: 'challenge-trust-source-1',
    target: { kind: 'trust_source', id: trustSourceId },
    trigger: 'random_sample',
    status: 'completed',
    questions: [],
    counterSearchIds: ['search-counter-1'],
    evidencePassageIds: [],
    outcome: 'unresolved',
    rationale: 'A counter-evidence search was completed, but the available material did not resolve the challenge.',
    limitations: ['The search did not identify an inspected independent counter-source.'],
    actor: { kind: 'agent', id: 'challenger-v1', name: 'Fact Check Challenger' },
    promptVersion: 'challenger-v1',
    createdAt: '2026-11-29T11:55:00Z',
    completedAt: '2026-11-29T12:00:00Z',
  }];
}

test('pins approved trust-source revisions and records challenge selection in the audit ledger', () => {
  const ledger = baseLedger();
  attachTrustedSourceChallenge(ledger);
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues, null, 2));
});

test('rejects trust-source evidence that does not match the pinned content and review revision', () => {
  const ledger = baseLedger();
  attachTrustedSourceChallenge(ledger);
  ledger.sources.find((item) => item.id === 'trusted-evidence-source')!.trustSourceRef!.contentHash = 'sha256:' + 'c'.repeat(64);
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((item) => item.code === 'trust_source_reference_missing'));
});

test('does not complete an audit while a selected challenge remains open', () => {
  const ledger = baseLedger();
  attachTrustedSourceChallenge(ledger);
  ledger.challenges![0].status = 'in_progress';
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((item) => item.code === 'completed_audit_has_open_challenges'));
});

test('records and challenges active assumptions or axioms independently from factual Claims', () => {
  const ledger = baseLedger();
  ledger.searches[0].assumptionIds = ['axiom-workload-representative'];
  ledger.assumptions = [{
    id: 'axiom-workload-representative',
    text: 'The selected workload represents ordinary local development use.',
    kind: 'axiom',
    sourceClaimIds: ['claim-1'],
    status: 'active',
    rationale: 'This assumption determines whether the hardware comparison is representative.',
    introducedBy: 'human-request',
  }];
  ledger.challengeSelection = {
    trigger: 'random_sample', sampleRate: 1, maxRandomTargets: 3, samplingKey: 'test-seed:audit-1',
    policyVersion: 'challenger-sampling-v1', decidedAt: '2026-11-29T12:00:00Z',
    decisions: [{
      target: { kind: 'assumption', id: 'axiom-workload-representative' },
      selected: true, sampleValue: computeChallengeSampleValue('test-seed:audit-1', { kind: 'assumption', id: 'axiom-workload-representative' }),
    }],
    reason: 'The stable sample selected the workload assumption.',
  };
  ledger.challenges = [{
    id: 'challenge-workload-assumption',
    target: { kind: 'assumption', id: 'axiom-workload-representative' },
    trigger: 'random_sample',
    status: 'completed',
    questions: [],
    counterSearchIds: ['search-counter-1'],
    evidencePassageIds: [],
    outcome: 'unresolved',
    rationale: 'The assumption was challenged, but the audit did not include enough independent workload data to settle representativeness.',
    limitations: ['No representative workload distribution was supplied.'],
    actor: { kind: 'agent', id: 'challenger', name: 'Fact Check Challenger' },
    promptVersion: 'challenger-v1',
    createdAt: '2026-11-29T11:55:00Z',
    completedAt: '2026-11-29T12:00:00Z',
  }];
  const valid = validateAuditLedger(ledger);
  assert.equal(valid.valid, true, JSON.stringify(valid.issues));
  ledger.assumptions[0].status = 'rejected';
  const inactive = validateAuditLedger(ledger);
  assert.ok(inactive.issues.some((item) => item.code === 'challenge_target_mismatch'));
});

test('requires an explicit Challenger selection decision on completed modern audits', () => {
  const ledger = baseLedger();
  delete ledger.challengeSelection;
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((item) => item.code === 'challenge_selection_invalid'));
});


test('validates Toulmin argument analysis and keeps reasoning findings separate from factual verdicts', () => {
  const ledger = baseLedger();
  ledger.claimRecords[0].reasoningReviewRequired = true;
  ledger.argumentAnalyses = [{
    id: 'argument-1',
    claimId: 'claim-1',
    groundsPassageIds: ['passage-1'],
    warrant: 'The figures refer to the same reporting entity, period and accounting basis.',
    backingPassageIds: [],
    qualifier: 'For the reporting period stated in the filing.',
    rebuttals: ['A restatement could change the comparison.'],
    alternativeExplanations: ['A change in reporting perimeter may explain the difference.'],
    assumptionIds: [],
    completeness: 'complete',
    limitations: ['The filing does not explain every operational driver.'],
    actor: { kind: 'agent', id: 'argument-reviewer', name: 'Argument Reviewer' },
    assessedAt: '2026-11-29T12:05:00Z',
  }];
  ledger.reasoningIssues = [{
    id: 'reasoning-1',
    claimId: 'claim-1',
    argumentAnalysisId: 'argument-1',
    family: 'inferential',
    kind: 'false_cause',
    status: 'suspected',
    materiality: 'high',
    description: 'The source presents a before/after change, while the narrative attributes it to one intervention.',
    rationale: 'The current evidence does not isolate the intervention from other changes in the period.',
    evidencePassageIds: [],
    searchIds: [],
    recommendedChecks: ['Look for a control group or suitable counterfactual.', 'Check other changes during the same period.'],
    actor: { kind: 'agent', id: 'reasoning-reviewer', name: 'Reasoning Reviewer' },
    assessedAt: '2026-11-29T12:06:00Z',
  }];
  const result = validateAuditLedger(ledger);
  assert.equal(result.valid, true, JSON.stringify(result.issues));
  assert.equal(ledger.assessments[0].verdict, 'supported');
});

test('blocks completion when a required argument review is missing or still partial', () => {
  const missing = baseLedger();
  missing.claimRecords[0].reasoningReviewRequired = true;
  const missingResult = validateAuditLedger(missing);
  assert.ok(missingResult.issues.some((item) => item.code === 'reasoning_review_missing'));

  const partial = baseLedger();
  partial.claimRecords[0].reasoningReviewRequired = true;
  partial.argumentAnalyses = [{
    id: 'argument-partial',
    claimId: 'claim-1',
    groundsPassageIds: [],
    warrant: null,
    backingPassageIds: [],
    qualifier: null,
    rebuttals: [],
    alternativeExplanations: [],
    assumptionIds: [],
    completeness: 'partial',
    limitations: ['The inference between the evidence and conclusion has not been established.'],
    actor: { kind: 'agent', id: 'argument-reviewer', name: 'Argument Reviewer' },
    assessedAt: '2026-11-29T12:05:00Z',
  }];
  const partialResult = validateAuditLedger(partial);
  assert.ok(partialResult.issues.some((item) => item.code === 'reasoning_review_incomplete'));
});

test('rejects argument grounds that do not resolve to inspected evidence linked to the Claim', () => {
  const ledger = baseLedger();
  ledger.argumentAnalyses = [{
    id: 'argument-invalid',
    claimId: 'claim-1',
    groundsPassageIds: ['missing-passage'],
    warrant: 'The evidence supports the inference.',
    backingPassageIds: [],
    qualifier: null,
    rebuttals: [],
    alternativeExplanations: [],
    assumptionIds: [],
    completeness: 'complete',
    limitations: [],
    actor: { kind: 'agent', id: 'argument-reviewer', name: 'Argument Reviewer' },
    assessedAt: '2026-11-29T12:05:00Z',
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((item) => item.code === 'argument_analysis_unknown_passage'));
});

test('allows the Challenger to target a reasoning issue and requires issue-linked counter-searches', () => {
  const ledger = baseLedger();
  ledger.argumentAnalyses = [{
    id: 'argument-1',
    claimId: 'claim-1',
    groundsPassageIds: ['passage-1'],
    warrant: 'The figures can be compared because they use the same basis.',
    backingPassageIds: [],
    qualifier: null,
    rebuttals: [],
    alternativeExplanations: [],
    assumptionIds: [],
    completeness: 'complete',
    limitations: [],
    actor: { kind: 'agent', id: 'argument-reviewer', name: 'Argument Reviewer' },
    assessedAt: '2026-11-29T12:05:00Z',
  }];
  ledger.reasoningIssues = [{
    id: 'reasoning-1',
    claimId: 'claim-1',
    argumentAnalysisId: 'argument-1',
    family: 'inferential',
    kind: 'false_cause',
    status: 'substantiated',
    materiality: 'high',
    description: 'The cited before/after comparison does not isolate the asserted cause.',
    rationale: 'No counterfactual or control group is presented.',
    evidencePassageIds: ['passage-1'],
    searchIds: ['search-counter-1'],
    recommendedChecks: [],
    actor: { kind: 'agent', id: 'reasoning-reviewer', name: 'Reasoning Reviewer' },
    assessedAt: '2026-11-29T12:06:00Z',
  }];
  ledger.searches[0].reasoningIssueIds = ['reasoning-1'];
  const target = { kind: 'reasoning_issue' as const, id: 'reasoning-1' };
  const samplingKey = 'test-seed:audit-1';
  ledger.challengeSelection = {
    trigger: 'random_sample',
    sampleRate: 1,
    maxRandomTargets: 3,
    samplingKey,
    policyVersion: 'challenger-sampling-v1',
    decidedAt: '2026-11-29T12:07:00Z',
    decisions: [{ target, selected: true, sampleValue: computeChallengeSampleValue(samplingKey, target) }],
    reason: 'The reasoning issue was selected for adversarial review.',
  };
  ledger.challenges = [{
    id: 'challenge-reasoning-1',
    target,
    trigger: 'random_sample',
    status: 'completed',
    questions: [],
    counterSearchIds: ['search-counter-1'],
    evidencePassageIds: ['passage-1'],
    outcome: 'withstood',
    rationale: 'The counter-review did not overturn the reasoning finding.',
    limitations: [],
    actor: { kind: 'agent', id: 'challenger', name: 'Fact Check Challenger' },
    promptVersion: 'challenger-v1',
    createdAt: '2026-11-29T12:07:00Z',
    completedAt: '2026-11-29T12:10:00Z',
  }];
  const valid = validateAuditLedger(ledger);
  assert.equal(valid.valid, true, JSON.stringify(valid.issues));

  ledger.searches[0].reasoningIssueIds = [];
  const unlinked = validateAuditLedger(ledger);
  assert.ok(unlinked.issues.some((item) => item.code === 'challenge_search_missing'));
});


test('rejects reasoning issue types assigned to the wrong family', () => {
  const ledger = baseLedger();
  ledger.argumentAnalyses = [{
    id: 'argument-1',
    claimId: 'claim-1',
    groundsPassageIds: ['passage-1'],
    warrant: 'The source data uses a consistent reporting basis.',
    backingPassageIds: [],
    qualifier: null,
    rebuttals: [],
    alternativeExplanations: [],
    assumptionIds: [],
    completeness: 'complete',
    limitations: [],
    actor: { kind: 'agent', id: 'argument-reviewer', name: 'Argument Reviewer' },
    assessedAt: '2026-11-29T12:05:00Z',
  }];
  ledger.reasoningIssues = [{
    id: 'reasoning-wrong-family',
    claimId: 'claim-1',
    argumentAnalysisId: 'argument-1',
    family: 'structural',
    kind: 'false_cause',
    status: 'suspected',
    materiality: 'high',
    description: 'The report infers causation from a before/after comparison.',
    rationale: 'The evidence does not rule out other changes during the same period.',
    evidencePassageIds: [],
    searchIds: [],
    recommendedChecks: ['Look for a suitable control group.'],
    actor: { kind: 'agent', id: 'reasoning-reviewer', name: 'Reasoning Reviewer' },
    assessedAt: '2026-11-29T12:06:00Z',
  }];
  const result = validateAuditLedger(ledger);
  assert.ok(result.issues.some((item) =>
    item.code === 'reasoning_issue_invalid' && item.path === 'reasoningIssues.family'));
});
