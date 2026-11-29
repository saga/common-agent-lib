import type { RelationAssertion } from './audit.js';

export interface SerializedGraphNode {
  id: string;
  [key: string]: unknown;
}

export interface SerializedGraphEdge {
  source: string;
  target: string;
  key: string;
  predicate: string;
  polarity?: 'affirmed' | 'negated';
  directional?: boolean;
  single_valued?: boolean;
  value?: number;
  unit?: string;
  valid_from?: string;
  valid_to?: string;
  period?: string;
  scope?: string;
  source_document: string;
  chunk_id: string;
  claim_ids?: string[];
  source_quote?: string | null;
  source_location?: Record<string, string | number> | null;
  content_hash?: string | null;
  extraction_run_id?: string | null;
  task_id?: string | null;
  worker_id?: string | null;
  extraction_model?: string | null;
  model_version?: string | null;
  prompt_version?: string | null;
}

export interface SerializedFactCheckGraph {
  schema_version: 1;
  directed: true;
  multigraph: true;
  nodes: SerializedGraphNode[];
  edges: SerializedGraphEdge[];
}

/**
 * Convert the Python NetworkX JSON export into Audit Ledger relation assertions.
 * Empty quotes and claim mappings are preserved as validation failures rather
 * than silently inventing provenance.
 */
export function relationAssertionsFromGraph(
  snapshot: SerializedFactCheckGraph,
  graphArtifactId?: string,
): RelationAssertion[] {
  if (snapshot.schema_version !== 1 || snapshot.directed !== true || snapshot.multigraph !== true) {
    throw new TypeError('Unsupported Fact Check graph snapshot.');
  }
  const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
  const ids = new Set<string>();
  return snapshot.edges.flatMap((edge) => {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      throw new TypeError(`Graph edge has an unknown endpoint: ${edge.source} -> ${edge.target}`);
    }
    if (!edge.key || !edge.source_document || !edge.chunk_id || !edge.predicate) {
      throw new TypeError('Graph edge is missing its key, source document, chunk or predicate.');
    }
    // Incidental graph edges stay in the graph snapshot; only Claim-mapped edges
    // enter the audit Ledger. Once a Claim is named, provenance is mandatory.
    if (!edge.claim_ids?.length) return [];
    const hasSourceLocator = Boolean(edge.source_location && Object.keys(edge.source_location).length > 0);
    if (!edge.source_quote?.trim() || !hasSourceLocator) {
      throw new TypeError(
        'Claim-linked graph relations require an exact source quote and locator before promotion.',
      );
    }
    const id = `${edge.source_document}:${edge.chunk_id}:${edge.key}`;
    if (ids.has(id)) throw new TypeError(`Duplicate graph relation assertion ID: ${id}`);
    ids.add(id);
    return [{
      id,
      subject: edge.source,
      predicate: edge.predicate,
      object: edge.target,
      ...(edge.polarity ? { polarity: edge.polarity } : {}),
      ...(edge.directional !== undefined ? { directional: edge.directional } : {}),
      ...(edge.single_valued !== undefined ? { singleValued: edge.single_valued } : {}),
      ...(edge.value !== undefined ? { value: edge.value } : {}),
      ...(edge.unit ? { unit: edge.unit } : {}),
      ...(edge.valid_from ? { validFrom: edge.valid_from } : {}),
      ...(edge.valid_to ? { validTo: edge.valid_to } : {}),
      ...(edge.period ? { period: edge.period } : {}),
      ...(edge.scope ? { scope: edge.scope } : {}),
      sourceDocumentId: edge.source_document,
      chunkId: edge.chunk_id,
      claimIds: edge.claim_ids ?? [],
      sourceQuote: edge.source_quote ?? '',
      ...(edge.source_location ? { sourceLocation: edge.source_location } : {}),
      ...(edge.content_hash ? { contentHash: edge.content_hash } : {}),
      ...(edge.extraction_run_id ? { extractionRunId: edge.extraction_run_id } : {}),
      ...(edge.task_id ? { taskId: edge.task_id } : {}),
      ...(edge.worker_id ? { workerId: edge.worker_id } : {}),
      ...(edge.extraction_model ? { extractionModel: edge.extraction_model } : {}),
      ...(edge.model_version ? { modelVersion: edge.model_version } : {}),
      ...(edge.prompt_version ? { promptVersion: edge.prompt_version } : {}),
      ...(graphArtifactId ? { graphArtifactId } : {}),
    }];
  });
}
