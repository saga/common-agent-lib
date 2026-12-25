import { createHash } from 'node:crypto';
import { relationAssertionsFromGraph, type AuditArtifactReference, type AuditLedger, type SerializedFactCheckGraph } from '../../src/index.js';
const originalText = '上海市长落马是因为人工智能。';
const relationId = 'doc-user-claim:block-1:relation-ai-cause';
const graphSnapshot: SerializedFactCheckGraph = {
  schema_version: 1, directed: true, multigraph: true,
  nodes: [{ id: '人工智能' }, { id: '上海市长落马' }],
  edges: [{
    source: '人工智能', target: '上海市长落马', key: 'relation-ai-cause',
    predicate: '导致', source_document: 'doc-user-claim', chunk_id: 'block-1',
    claim_ids: ['claim-ai-cause'], source_quote: originalText,
    source_location: { paragraph: 1, locator: 'message:standalone-claim:sentence-1' },
    extraction_run_id: 'extract-shanghai-ai-2026-11-29',
    task_id: 'extract-relation-claim-ai-cause', worker_id: 'relation-extractor-1',
    extraction_model: 'GPT-6', model_version: 'GPT-6', prompt_version: 'relation-extraction-v1',
  }],
};
const graphText = JSON.stringify(graphSnapshot);
const sha256 = (value: string | Uint8Array) => 'sha256:' + createHash('sha256').update(value).digest('hex');
export const shanghaiAiClaimAuditId = 'case-shanghai-ai-mayor-2026-11-29';

export function createShanghaiAiClaimCase(input: {
  originalArtifact?: AuditArtifactReference;
  graphArtifact?: AuditArtifactReference;
  sourceArtifacts?: AuditArtifactReference[];
} = {}): {
  ledger: AuditLedger;
  originalBytes: Uint8Array;
  graphBytes: Uint8Array;
  sourceCaptures: Array<{ id: string; bytes: Uint8Array }>;
} {
  const originalBytes = new TextEncoder().encode(originalText);
  const graphBytes = new TextEncoder().encode(graphText);
  const originalHash = sha256(originalBytes);
  const graphHash = sha256(graphBytes);
  const relationAssertions = relationAssertionsFromGraph(graphSnapshot, input.graphArtifact?.id ?? 'graph-snapshot');
  const capturedAt = '2026-11-29T06:00:00.000Z';
  const originalArtifact = input.originalArtifact ?? {
    id: 'original-document', role: 'original_document' as const,
    uri: 'fixture://shanghai-ai-claim/original.txt', contentHash: originalHash,
    capturedAt, storageProvider: 'test-fixture',
  };
  const graphArtifact = input.graphArtifact ?? {
    id: 'graph-snapshot', role: 'graph_snapshot' as const,
    uri: 'fixture://shanghai-ai-claim/graph.json', contentHash: graphHash,
    capturedAt, storageProvider: 'test-fixture',
  };
  const sourceSnapshotTexts: Record<string, string> = {
    'source-ccdi': '中央政治局委员、上海市委书记陈吉宁涉嫌严重违纪违法，目前正接受中央纪委国家监委审查调查。',
    'source-shanghai-gov': '市长：朱忠明',
    'source-reuters': 'Shanghai Mayor Zhu Zhongming is currently the city’s highest-ranking active official.',
    'source-spp-chenliangyu': '支持上海市劳动和社会保障局违规贷给不法企业主和有关公司巨额社保基金',
  };
  const sourceCaptureArtifacts: AuditArtifactReference[] = Object.entries(sourceSnapshotTexts).map(([sourceId, text]) => ({
    id: 'capture-' + sourceId,
    role: 'source_capture',
    uri: 'fixture://shanghai-ai-claim/' + sourceId + '.txt',
    contentHash: sha256(new TextEncoder().encode(text)),
    capturedAt,
    storageProvider: 'test-fixture',
  }));
  const actor = {
    kind: 'model' as const, id: 'openai-fact-check', name: 'Fact Check Research Model',
    provider: 'openai', model: 'GPT-6', modelVersion: 'GPT-6',
    promptVersion: 'shanghai-claim-review-v1',
  };
  const ledger: AuditLedger = {
    schemaVersion: 1, auditId: shanghaiAiClaimAuditId,
    document: {
      document: { documentId: 'doc-user-claim', title: 'User-submitted statement', contentHash: originalHash },
      inputMode: 'standalone_claim',
      contentHash: originalHash, capturedAt, artifactId: originalArtifact.id,
    },
    artifacts: [originalArtifact, graphArtifact, ...(input.sourceArtifacts ?? sourceCaptureArtifacts)],
    blocks: [{
      id: 'block-1', kind: 'paragraph', locator: 'user message, sentence 1',
      textHash: originalHash, disposition: 'claim',
      claimIds: ['claim-mayor-role', 'claim-ai-cause'], artifactId: originalArtifact.id,
    }],
    claims: [{
      id: 'claim-mayor-role',
      document: { documentId: 'doc-user-claim', title: 'User-submitted statement', contentHash: originalHash },
      text: '上海市长落马', kind: 'historical_fact', priority: 'high', checkability: 'high',
      location: { paragraph: 1, quote: '上海市长落马' }, entities: ['上海市长'], citationMarkers: [],
    }, {
      id: 'claim-ai-cause',
      document: { documentId: 'doc-user-claim', title: 'User-submitted statement', contentHash: originalHash },
      text: originalText, kind: 'causal', priority: 'high', checkability: 'medium',
      location: { paragraph: 1, quote: originalText }, entities: ['上海市长', '人工智能'], citationMarkers: [],
    }],
    claimRecords: [{
      claimId: 'claim-mayor-role', blockIds: ['block-1'], status: 'completed', counterEvidenceSearchRequired: true,
    }, {
      claimId: 'claim-ai-cause', blockIds: ['block-1'], status: 'completed', counterEvidenceSearchRequired: true,
    }],
    searches: [{
      id: 'search-claim-ambiguity', claimIds: ['claim-mayor-role', 'claim-ai-cause'],
      relationIds: [relationId],
      query: '“上海市长落马是因为人工智能” 上海市长 落马 人工智能 传言 核实',
      surface: 'web-search', intent: 'support', searchedAt: capturedAt, status: 'completed',
      resultSourceIds: ['source-ccdi', 'source-reuters'],
    }, {
      id: 'search-current-official', claimIds: ['claim-mayor-role', 'claim-ai-cause'],
      relationIds: [relationId],
      query: 'site:ccdi.gov.cn 陈吉宁 接受审查调查 2026年11月24日 上海市委书记',
      surface: 'official-government', intent: 'counter', searchedAt: capturedAt, status: 'completed',
      resultSourceIds: ['source-ccdi', 'source-shanghai-gov'],
    }, {
      id: 'search-mayor-office', claimIds: ['claim-mayor-role'],
      query: 'site:shanghai.gov.cn 朱忠明 上海市市长 2026 11月 陈吉宁 调查',
      surface: 'official-government', intent: 'counter', searchedAt: capturedAt, status: 'completed',
      resultSourceIds: ['source-shanghai-gov'],
    }, {
      id: 'search-historical-case', claimIds: ['claim-mayor-role'],
      query: '上海市长 陈良宇 落马 案件 原因 官方 调查 2006',
      surface: 'official-government', intent: 'independent', searchedAt: capturedAt, status: 'completed',
      resultSourceIds: ['source-spp-chenliangyu'],
    }],
    sources: [{
      id: 'source-ccdi', title: '陈吉宁涉嫌严重违纪违法正接受中央纪委国家监委审查调查',
      uri: 'https://www.ccdi.gov.cn/toutiaon/202611/t20261124_524167.html',
      publisher: '中央纪委国家监委网站', sourceKind: 'primary',
      publishedAt: '2026-11-24T19:35:00+08:00', accessedAt: capturedAt, isPrimarySource: true, derivedFrom: [],
      lineageStatus: 'verified_independent', discoveredBySearchIds: ['search-claim-ambiguity', 'search-current-official'],
      contentHash: sha256(new TextEncoder().encode(sourceSnapshotTexts['source-ccdi'])), artifactId: 'capture-source-ccdi',
    }, {
      id: 'source-shanghai-gov', title: '朱忠明_上海市人民政府',
      uri: 'https://www.shanghai.gov.cn/zhuzhongming/index.html',
      publisher: '上海市人民政府', sourceKind: 'primary',
      accessedAt: capturedAt, isPrimarySource: true, derivedFrom: [],
      lineageStatus: 'verified_independent', discoveredBySearchIds: ['search-current-official', 'search-mayor-office'],
      contentHash: sha256(new TextEncoder().encode(sourceSnapshotTexts['source-shanghai-gov'])), artifactId: 'capture-source-shanghai-gov',
    }, {
      id: 'source-reuters', title: 'Downfall of Shanghai Party chief opens route to pinnacle of politics',
      uri: 'https://www.reuters.com/world/china/downfall-shanghai-party-chief-opens-route-pinnacle-politics-2026-11-27/',
      publisher: 'Reuters', sourceKind: 'news',
      publishedAt: '2026-11-27T00:00:00Z', accessedAt: capturedAt, isPrimarySource: false, derivedFrom: ['source-ccdi'],
      lineageStatus: 'known_dependent', discoveredBySearchIds: ['search-claim-ambiguity'],
      contentHash: sha256(new TextEncoder().encode(sourceSnapshotTexts['source-reuters'])), artifactId: 'capture-source-reuters',
    }, {
      id: 'source-spp-chenliangyu', title: '中央纪委负责人就查处陈良宇案答记者问',
      uri: 'https://www.spp.gov.cn/zdgz/200707/t20070730_27317.shtml',
      publisher: '中华人民共和国最高人民检察院', sourceKind: 'primary',
      publishedAt: '2007-07-30T00:00:00Z', accessedAt: capturedAt,
      isPrimarySource: true, derivedFrom: [],
      lineageStatus: 'verified_independent', discoveredBySearchIds: ['search-historical-case'],
      contentHash: sha256(new TextEncoder().encode(sourceSnapshotTexts['source-spp-chenliangyu'])), artifactId: 'capture-source-spp-chenliangyu',
    }],
    passages: [{
      id: 'passage-ccdi', sourceId: 'source-ccdi',
      text: '中央政治局委员、上海市委书记陈吉宁涉嫌严重违纪违法，目前正接受中央纪委国家监委审查调查。',
      location: { locator: '#main-content > p:nth-of-type(1)', quote: '中央政治局委员、上海市委书记陈吉宁涉嫌严重违纪违法，目前正接受中央纪委国家监委审查调查。' },
      extractionMethod: 'official-page-text',
    }, {
      id: 'passage-mayor', sourceId: 'source-shanghai-gov', text: '市长：朱忠明',
      location: { locator: '#mayor-profile', quote: '市长：朱忠明' }, extractionMethod: 'official-page-text',
    }, {
      id: 'passage-reuters', sourceId: 'source-reuters',
      text: 'Shanghai Mayor Zhu Zhongming is currently the city’s highest-ranking active official.',
      location: { locator: 'article:paragraph:1', quote: 'Shanghai Mayor Zhu Zhongming is currently the city’s highest-ranking active official.' },
      extractionMethod: 'news-article-text',
    }, {
      id: 'passage-chenliangyu', sourceId: 'source-spp-chenliangyu',
      text: '支持上海市劳动和社会保障局违规贷给不法企业主和有关公司巨额社保基金',
      location: { locator: '#content > p:nth-of-type(2)', quote: '支持上海市劳动和社会保障局违规贷给不法企业主和有关公司巨额社保基金' },
      extractionMethod: 'official-page-text',
    }],
    evidenceLinks: [{
      claimId: 'claim-mayor-role', evidencePassageId: 'passage-ccdi', relation: 'qualifies',
      rationale: 'The official investigation notice identifies Chen Jining as Shanghai Party Secretary, not mayor.', directness: 'direct',
    }, {
      claimId: 'claim-mayor-role', evidencePassageId: 'passage-mayor', relation: 'qualifies',
      rationale: 'The Shanghai government identifies Zhu Zhongming as the city mayor.', directness: 'direct',
    }, {
      claimId: 'claim-mayor-role', evidencePassageId: 'passage-reuters', relation: 'qualifies',
      rationale: 'Reuters also identifies Zhu Zhongming as mayor in its coverage.', directness: 'direct',
    }, {
      claimId: 'claim-mayor-role', evidencePassageId: 'passage-chenliangyu', relation: 'qualifies',
      rationale: 'If the statement refers to former Shanghai mayor Chen Liangyu, the 2007 official case summary describes the social-security-fund scandal and related corruption allegations.',
      directness: 'direct',
    }, {
      claimId: 'claim-ai-cause', evidencePassageId: 'passage-ccdi', relation: 'qualifies',
      rationale: 'The official notice confirms an investigation but does not state that AI caused it or provide a specific cause.', directness: 'indirect',
    }],
    citations: [], numericChecks: [],
    relationAssertions,
    relationAuditRecords: [{
      relationAssertionId: relationId, status: 'no_relevant_evidence',
      statusReason: 'Searches found no reliable evidence connecting AI to the investigation.',
      counterSearchRequired: true,
    }],
    relationAssessments: [{
      id: 'relation-assessment-ai-cause', relationAssertionId: relationId, verdict: 'unverifiable',
      summary: 'No reliable evidence establishes a causal link between AI and the investigation.',
      reasoning: 'The official notice confirms the investigation but gives no cause. Reporting that discusses the event does not establish an AI-related causal mechanism.',
      evidencePassageIds: [], limitations: ['The public notice does not disclose detailed case facts or a specific cause.'],
      checkedAt: capturedAt, confidence: 'high', actor,
    }],
    entityIdentityAssessments: [{
      id: 'entity-assessment-shanghai-mayor', canonicalName: '上海市长（指代未解析）',
      entityType: 'public_office_role', aliases: ['上海市长'],
      sourceMentionRefs: ['mention:上海市长:1'], graphArtifactId: graphArtifact.id, status: 'ambiguous',
      rationale: 'The claim gives no name or date. For the current 2026 event, the investigation notice names Shanghai Party Secretary Chen Jining while the mayor is Zhu Zhongming. A historical reading could instead refer to former mayor Chen Liangyu, whose 2006 case concerned misuse of social-security funds and corruption. These people and events cannot be merged.',
      actor, assessedAt: capturedAt, evidencePassageIds: ['passage-ccdi', 'passage-mayor', 'passage-chenliangyu'],
    }],
    credibilityRatings: [{
      id: 'credibility-mayor-role', targetKind: 'claim', targetId: 'claim-mayor-role', level: 'insufficient',
      dimensions: {
        sourceQuality: 'very_high', evidenceDirectness: 'high', independence: 'moderate',
        consistency: 'high', temporalRelevance: 'high', scopeMatch: 'low',
      },
      rationale: 'Official sources identify current office holders, but the user wording gives no person or date and could refer to a historical event.',
      supportingPassageIds: [], contradictingPassageIds: [],
      searchRecordIds: ['search-claim-ambiguity', 'search-current-official', 'search-mayor-office', 'search-historical-case'],
      actor, assessedAt: capturedAt, rubricVersion: '1.0',
      interpretation: 'evidence_strength_not_truth_probability',
    }, {
      id: 'credibility-ai-cause-claim', targetKind: 'claim', targetId: 'claim-ai-cause', level: 'insufficient',
      dimensions: {
        sourceQuality: 'very_high', evidenceDirectness: 'insufficient', independence: 'insufficient',
        consistency: 'insufficient', temporalRelevance: 'very_high', scopeMatch: 'insufficient',
      },
      rationale: 'The inspected official notice establishes the investigation but does not disclose a cause or support the AI-causation assertion.',
      supportingPassageIds: [], contradictingPassageIds: [],
      searchRecordIds: ['search-claim-ambiguity', 'search-current-official'],
      actor, assessedAt: capturedAt, rubricVersion: '1.0',
      interpretation: 'evidence_strength_not_truth_probability',
    }, {
      id: 'credibility-mayor-identity', targetKind: 'entity_identity',
      targetId: 'entity-assessment-shanghai-mayor', level: 'moderate',
      dimensions: {
        sourceQuality: 'very_high', evidenceDirectness: 'high', independence: 'moderate',
        consistency: 'high', temporalRelevance: 'high', scopeMatch: 'low',
      },
      rationale: 'Official sources identify office holders, but the unqualified phrase does not resolve to one person or event.',
      supportingPassageIds: ['passage-ccdi', 'passage-mayor', 'passage-chenliangyu'],
      contradictingPassageIds: [], searchRecordIds: [],
      actor, assessedAt: capturedAt, rubricVersion: '1.0',
      interpretation: 'evidence_strength_not_truth_probability',
    }, {
      id: 'credibility-ai-cause', targetKind: 'relation_assertion', targetId: relationId, level: 'insufficient',
      dimensions: {
        sourceQuality: 'very_high', evidenceDirectness: 'insufficient', independence: 'insufficient',
        consistency: 'insufficient', temporalRelevance: 'very_high', scopeMatch: 'insufficient',
      },
      rationale: 'The available high-quality official source confirms the investigation but does not support the claimed AI cause. Evidence strength for this causal relation is insufficient.',
      supportingPassageIds: [], contradictingPassageIds: [],
      searchRecordIds: ['search-claim-ambiguity', 'search-current-official'],
      actor, assessedAt: capturedAt, rubricVersion: 'fact-check-credibility-v1',
      interpretation: 'evidence_strength_not_truth_probability',
    }],
    assessments: [{
      id: 'assessment-mayor-role', claimId: 'claim-mayor-role', verdict: 'unverifiable',
      summary: 'The statement is underspecified: it gives neither a person nor a date, and can refer to different Shanghai officials and events.',
      reasoning: 'For the current 2026 event, the 24 November official notice names Chen Jining as Shanghai Party Secretary, while the Shanghai government identifies Zhu Zhongming as mayor. If the statement instead refers to former mayor Chen Liangyu, the official 2007 case summary describes a social-security-fund scandal and related corruption allegations. Without a date or name, the phrase cannot be resolved to one event.',
      evidencePassageIds: ['passage-ccdi', 'passage-mayor', 'passage-reuters', 'passage-chenliangyu'],
      limitations: ['This Claim is ambiguous without a named person or time period. The current-event interpretation misidentifies the office; the historical interpretation is a different case.'],
      checkedAt: capturedAt, mode: 'current', confidence: 'high', actor,
    }, {
      id: 'assessment-ai-cause', claimId: 'claim-ai-cause', verdict: 'unverifiable',
      summary: 'No reliable public evidence found that AI caused the investigation.',
      reasoning: 'The official notice states only that Chen Jining is suspected of serious disciplinary and legal violations and is under investigation. It does not identify AI as a cause. Lack of a disclosed cause is not proof that AI was not involved, so the causal claim is unverifiable rather than contradicted.',
      evidencePassageIds: ['passage-ccdi'],
      limitations: ['The public investigation notice does not disclose detailed allegations or causal facts.'],
      checkedAt: capturedAt, mode: 'current', confidence: 'high', actor,
    }],
    challengeSelection: {
      trigger: 'not_selected',
      sampleRate: 0.1,
      maxRandomTargets: 3,
      samplingKey: 'fact-check-challenger-v1:case-shanghai-ai-mayor-2026-11-29',
      policyVersion: 'challenger-sampling-v1',
      decidedAt: capturedAt,
      decisions: [],
      reason: 'No challenge target was selected for this regression fixture.',
    },
    status: 'completed', createdAt: capturedAt, completedAt: capturedAt,
  };
  return {
    ledger, originalBytes, graphBytes,
    sourceCaptures: Object.entries(sourceSnapshotTexts).map(([sourceId, text]) => ({
      id: 'capture-' + sourceId,
      bytes: new TextEncoder().encode(text),
    })),
  };
}
