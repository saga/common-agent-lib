"""Prompts kept close to the Anthropic Knowledge Graph Cookbook."""

EXTRACTION_PROMPT_VERSION = "anthropic-knowledge-graph-v2"

EXTRACTION_PROMPT = """Extract a knowledge graph from the document below.

<document>
{text}
</document>

Material Claims supplied by the caller:
{claim_context}

Guidelines:
- Extract only entities and relations needed to understand the supplied material Claims. Skip incidental mentions.
- For each entity, write a one-sentence description grounded in this document. These descriptions are used later to disambiguate entities with similar names.
- Use the available entity types precisely; identical names can refer to different entity types.
- Predicates should be short verb phrases ("commanded", "launched from", "part of").
- Every relation must connect two entities you extracted. Include source_type and target_type when an endpoint name could be ambiguous.
- For each relation, provide source_quote as an exact, contiguous quotation from the document that expresses that relation. Never paraphrase or invent a quote.
- Set claim_ids only to IDs from the supplied Claim list whose propositions this exact relation expresses. Do not copy all Claim IDs from the document or chunk.
- If no supplied Claim is directly expressed by a relation, leave claim_ids empty. Do not invent a relation to make the graph look complete.
"""

RESOLVE_PROMPT = """Below are {entity_type} entities extracted from several documents.

Some are different surface forms of the same real-world entity.
{entity_list}

Cluster them.
Each input name must appear in exactly one cluster's aliases list.
Entities that are genuinely distinct get their own single-element cluster.
Use the descriptions to avoid merging entities that merely share a name.
The canonical name should be the most complete, unambiguous form.
"""

SUMMARIZE_PROMPT = """Generate a knowledge-graph profile for this entity.

Entity: {name} ({entity_type})

Source excerpts mentioning this entity:
{excerpts}

Known relations in the graph:
{relations}

Write a 2-3 paragraph factual summary synthesized from the excerpts, resolving any contradictions by preferring the most specific claim. Include 3-5 atomic key facts, each traceable to the supplied source documents. For the time range, use YYYY or YYYY-MM format, or "unknown"/"ongoing" where appropriate. Do not invent facts not supported by the excerpts.
"""
