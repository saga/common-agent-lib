import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateAuditLedger,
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
    }],
    blocks: [{
      id: 'block-1', kind: 'paragraph', locator: 'page 1, paragraph 1',
      disposition: 'claim', claimIds: ['claim-1'],
    }],
    claims: [claim],
    claimRecords: [{
      claimId: 'claim-1', blockIds: ['block-1'], status: 'completed',
      counterEvidenceSearchRequired: false,
    }],
    searches: [{ id: 'search-counter-1', claimIds: ['claim-1'], query: 'Example Corp revenue decrease correction', surface: 'web', intent: 'counter', searchedAt: '2026-11-29T11:20:00Z', status: 'completed' }],
    sources: [{
      id: 'source-1', title: 'Annual filing', uri: 'https://example.org/filing',
      sourceKind: 'audited_financial', accessedAt: '2026-11-29T11:30:00Z',
      isPrimarySource: true, derivedFrom: [],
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
      reportedValue: 0.2, calculatedValue: 0.2, formula: '(120-100)/100',
      inputs: { previous: 100, current: 120 }, passed: true,
    }],
    credibilityRatings: [claimCredibilityRating],
    assessments: [assessment],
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

test('requires separate credibility ratings for high-impact Claims, relations and ambiguous identities', () => {
  const ledger = baseLedger();
  ledger.credibilityRatings = [];
  ledger.relationAssertions = [{
    id: 'relation-high-impact', subject: 'Example Corp', predicate: 'reported_revenue_growth', object: '20%',
    sourceDocumentId: 'doc-1', chunkId: 'block-1', claimIds: ['claim-1'], sourceQuote: 'Revenue increased by 20%.',
  }];
  ledger.entityIdentityAssessments = [{
    id: 'identity-ambiguous', canonicalName: 'Example Corp', entityType: 'organization',
    aliases: ['Example'], sourceMentionRefs: ['doc-1:block-1:mention-1'], graphArtifactId: 'graph-snapshot',
    status: 'ambiguous', rationale: 'The source does not establish whether both names refer to the same legal entity.',
    actor: { kind: 'agent', id: 'entity-resolver', name: 'Entity Resolver' },
    assessedAt: '2026-11-29T11:45:00Z', evidencePassageIds: ['passage-1'],
  }];
  const result = validateAuditLedger(ledger);
  assert.equal(result.issues.filter((x) => x.code === 'credibility_missing_rating').length, 3);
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
