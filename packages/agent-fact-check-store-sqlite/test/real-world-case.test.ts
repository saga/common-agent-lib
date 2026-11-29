import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateAuditLedger } from '@saga/agent-fact-check';
import { createShanghaiAiClaimCase, shanghaiAiClaimAuditId } from '../../agent-fact-check/test/fixtures/shanghai-ai-claim.js';
import { SqliteFactCheckStore } from '../src/index.js';

test('persists and reloads the complete Shanghai AI-cause case with immutable source artifacts', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'fact-check-real-case-'));
  const store = new SqliteFactCheckStore({
    filename: path.join(root, 'ledger.sqlite'),
    artifactDirectory: path.join(root, 'artifacts'),
  });
  try {
    const fixture = createShanghaiAiClaimCase();
    const originalArtifact = store.putArtifact({
      auditId: shanghaiAiClaimAuditId, id: 'original-document',
      role: 'original_document', bytes: fixture.originalBytes, mediaType: 'text/plain',
    });
    const graphArtifact = store.putArtifact({
      auditId: shanghaiAiClaimAuditId, id: 'graph-snapshot',
      role: 'graph_snapshot', bytes: fixture.graphBytes, mediaType: 'application/json',
    });
    const { ledger } = createShanghaiAiClaimCase({ originalArtifact, graphArtifact });
    const revision = store.saveAudit(ledger);
    const restored = store.loadAudit(shanghaiAiClaimAuditId);
    assert.equal(revision.revision, 1);
    assert.ok(restored);
    assert.equal(validateAuditLedger(restored!).valid, true);
    assert.equal(restored!.assessments.find((x) => x.claimId === 'claim-ai-cause')?.verdict, 'unverifiable');
    assert.deepEqual(store.readArtifact('original-document'), fixture.originalBytes);
    assert.deepEqual(store.readArtifact('graph-snapshot'), fixture.graphBytes);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
