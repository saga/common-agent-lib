export type FactCheckWorkKind =
  | 'document_chunk_extract'
  | 'claim_verify'
  | 'argument_analyze'
  | 'relation_verify'
  | 'consistency_review'
  | 'entity_resolve'
  | 'entity_profile'
  | 'challenge';

export interface ImmutableInputRef {
  id: string;
  kind: 'document' | 'claim' | 'evidence' | 'entity' | 'relation' | 'graph_snapshot' | 'worker_output' | 'trust_source' | 'assumption' | 'argument_analysis' | 'reasoning_issue';
  contentHash: string;
  uri?: string;
}
export interface FactCheckWorkItem {
  id: string;
  auditId: string;
  kind: FactCheckWorkKind;
  subjectId: string;
  inputs: ImmutableInputRef[];
  /** Explicitly approved shared context; sibling task outputs are excluded by default. */
  sharedContextRefs: ImmutableInputRef[];
  isolation: {
    siblingOutputsVisible: false;
    mutableSharedMemory: false;
    maxContextTokens?: number;
  };
  dependsOn: string[];
  createdAt: string;
}
export interface FactCheckWorkerIdentity {
  actorId: string;
  actorName: string;
  actorKind: 'agent' | 'model' | 'deterministic_rule' | 'human';
  provider?: string;
  model?: string;
  modelVersion?: string;
  promptVersion?: string;
  skillVersion?: string;
  runtimeVersion?: string;
}
export interface FactCheckWorkExecution {
  workItemId: string;
  worker: FactCheckWorkerIdentity;
  sessionId?: string;
  startedAt: string;
  completedAt?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'blocked';
  inputHashes: Record<string, string>;
  outputRefs: ImmutableInputRef[];
  errorCode?: string;
  errorSummary?: string;
}
export interface FactCheckWorkPlan {
  schemaVersion: 1;
  auditId: string;
  workItems: FactCheckWorkItem[];
}

/**
 * Build independent work items. Each worker receives only its own frozen
 * inputs and explicitly approved shared references; no sibling output is
 * implicitly added to its prompt/context.
 */
export function createIsolatedWorkPlan(input: {
  auditId: string;
  kind: FactCheckWorkKind;
  subjects: Array<{ id: string; inputs: ImmutableInputRef[] }>;
  sharedContextRefs?: ImmutableInputRef[];
  createdAt: string;
}): FactCheckWorkPlan {
  const ids = new Set<string>();
  const shared = input.sharedContextRefs ?? [];
  return {
    schemaVersion: 1,
    auditId: input.auditId,
    workItems: input.subjects.map((subject) => {
      if (ids.has(subject.id)) throw new TypeError('Duplicate work subject ID: ' + subject.id);
      ids.add(subject.id);
      return {
        id: input.auditId + ':' + input.kind + ':' + subject.id,
        auditId: input.auditId,
        kind: input.kind,
        subjectId: subject.id,
        inputs: [...subject.inputs],
        sharedContextRefs: [...shared],
        isolation: { siblingOutputsVisible: false, mutableSharedMemory: false },
        dependsOn: [],
        createdAt: input.createdAt,
      };
    }),
  };
}

/** Validate the immutable input boundary and the execution provenance before merge. */
export function validateWorkExecutions(
  plan: FactCheckWorkPlan,
  executions: FactCheckWorkExecution[],
): string[] {
  const issues: string[] = [];
  const items = new Map(plan.workItems.map((item) => [item.id, item]));
  const seen = new Set<string>();
  for (const item of plan.workItems) {
    if (item.isolation.siblingOutputsVisible !== false || item.isolation.mutableSharedMemory !== false) {
      issues.push('isolation_policy_violation:' + item.id);
    }
    for (const dependency of item.dependsOn) {
      if (!items.has(dependency)) issues.push('unknown_dependency:' + item.id + ':' + dependency);
    }
  }
  for (const execution of executions) {
    const item = items.get(execution.workItemId);
    if (!item) {
      issues.push('unknown_work_item:' + execution.workItemId);
      continue;
    }
    if (seen.has(execution.workItemId)) issues.push('duplicate_execution:' + execution.workItemId);
    seen.add(execution.workItemId);
    if (execution.status === 'completed' && (!execution.worker.actorId.trim() || !execution.worker.actorName.trim())) {
      issues.push('missing_worker_identity:' + execution.workItemId);
    }
    if (execution.status === 'completed' && ['agent', 'model'].includes(execution.worker.actorKind)
      && (!execution.worker.provider?.trim() || !execution.worker.model?.trim() || !execution.worker.promptVersion?.trim())) {
      issues.push('missing_worker_model_provenance:' + execution.workItemId);
    }
    if (execution.status === 'completed' && !execution.completedAt) {
      issues.push('completed_without_timestamp:' + execution.workItemId);
    }
    if (execution.status === 'completed' && execution.outputRefs.length === 0) {
      issues.push('completed_without_output:' + execution.workItemId);
    }
    const allowedInputIds = new Set([...item.inputs, ...item.sharedContextRefs].map((input) => input.id));
    for (const suppliedInputId of Object.keys(execution.inputHashes)) {
      if (!allowedInputIds.has(suppliedInputId)) {
        issues.push('unapproved_context_input:' + execution.workItemId + ':' + suppliedInputId);
      }
    }
    for (const input of [...item.inputs, ...item.sharedContextRefs]) {
      if (execution.inputHashes[input.id] !== input.contentHash) {
        issues.push('input_hash_mismatch:' + execution.workItemId + ':' + input.id);
      }
    }
  }
  for (const item of plan.workItems) {
    if (!seen.has(item.id)) issues.push('missing_execution:' + item.id);
  }
  return issues;
}
