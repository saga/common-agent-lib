/** Minimal source fields needed to build a provenance graph. */
export interface EvidenceSourceLineageInput {
  id: string;
  derivedFrom: string[];
  lineageStatus?: 'verified_independent' | 'known_dependent' | 'unknown';
}

/** Returns known transitive source dependencies; this does not judge source quality. */
export function findSharedEvidenceAncestors(sources: readonly EvidenceSourceLineageInput[]): Map<string, string[]> {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const ancestors = new Map<string, Set<string>>();
  const visit = (id: string, visiting: Set<string>): Set<string> => {
    const known = ancestors.get(id);
    if (known) return known;
    if (visiting.has(id)) return new Set();
    const nextVisiting = new Set(visiting).add(id);
    const result = new Set<string>();
    for (const parentId of byId.get(id)?.derivedFrom ?? []) {
      result.add(parentId);
      for (const ancestor of visit(parentId, nextVisiting)) result.add(ancestor);
    }
    ancestors.set(id, result);
    return result;
  };
  for (const source of sources) visit(source.id, new Set());
  return new Map(sources.map((source) => [source.id, [...(ancestors.get(source.id) ?? [])]]));
}

export interface EvidenceSourceLineage {
  sourceId: string;
  status: 'verified_independent' | 'known_dependent' | 'unknown';
  /** Includes the source itself and all known upstream ancestors. */
  sourceLineageIds: string[];
}

/** Build an explicit lineage view. Absence of a known parent is not proof of independence. */
export function buildEvidenceSourceLineage(sources: readonly EvidenceSourceLineageInput[]): Map<string, EvidenceSourceLineage> {
  const ancestors = findSharedEvidenceAncestors(sources);
  return new Map(sources.map((source) => {
    const status = source.lineageStatus
      ?? (source.derivedFrom.length > 0 ? 'known_dependent' : 'unknown');
    return [source.id, {
      sourceId: source.id,
      status,
      sourceLineageIds: [...new Set([source.id, ...(ancestors.get(source.id) ?? [])])].sort(),
    }] as const;
  }));
}
