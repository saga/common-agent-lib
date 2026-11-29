"""Prompts kept close to the Anthropic Knowledge Graph Cookbook."""

EXTRACTION_PROMPT_VERSION = "anthropic-knowledge-graph-v1"

EXTRACTION_PROMPT = """Extract a knowledge graph from the document below.

<document>
{text}
</document>

Guidelines:
- Extract only entities that are central to what this document is about — skip incidental mentions.
- For each entity, write a one-sentence description grounded in this document. These descriptions are used later to disambiguate entities with similar names.
- Predicates should be short verb phrases ("commanded", "launched from", "part of").
- Every relation must connect two entities you extracted.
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
