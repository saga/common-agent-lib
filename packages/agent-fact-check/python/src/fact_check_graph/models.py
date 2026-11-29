"""Pydantic schemas aligned with Anthropic's Knowledge Graph Cookbook."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

EntityType = Literal[
    "PERSON", "ORGANIZATION", "LOCATION", "EVENT", "ARTIFACT",
    "PRODUCT", "SOFTWARE", "SERVICE", "STANDARD", "CONCEPT", "DATASET", "METRIC", "OTHER",
]


class Entity(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1)
    type: EntityType
    description: str


class Relation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: str = Field(min_length=1)
    predicate: str = Field(min_length=1)
    target: str = Field(min_length=1)
    source_type: EntityType | None = None
    target_type: EntityType | None = None
    claim_ids: list[str] = Field(default_factory=list)
    source_quote: str | None = None
    # These offsets are computed by pipeline code, never trusted from model output.
    source_quote_start_char: int | None = None
    source_quote_end_char: int | None = None


class ExtractedGraph(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entities: list[Entity]
    relations: list[Relation]


class Cluster(BaseModel):
    model_config = ConfigDict(extra="forbid")

    canonical: str = Field(min_length=1)
    aliases: list[str]


class ResolvedClusters(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clusters: list[Cluster]


class EntityMention(BaseModel):
    """Deterministic exact-string mention span within one supplied chunk."""

    model_config = ConfigDict(extra="forbid")

    id: str
    entity_name: str
    entity_type: EntityType | None = None
    start_char: int
    end_char: int
    quote: str


class DocumentGraph(BaseModel):
    """A Cookbook graph plus the minimum source envelope required by Fact Check."""

    model_config = ConfigDict(extra="forbid")

    document_id: str
    chunk_id: str
    content_hash: str | None = None
    extraction_model: str
    provider: str | None = None
    model_version: str | None = None
    prompt_version: str | None = None
    extraction_run_id: str | None = None
    task_id: str | None = None
    worker_id: str | None = None
    claim_ids: list[str] = Field(default_factory=list)
    source_location: dict[str, str | int] | None = None
    source_quote: str | None = None
    entity_mentions: list[EntityMention] = Field(default_factory=list)
    entities: list[Entity]
    relations: list[Relation]


class ExtractionSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1] = 1
    extractor: str
    prompt_version: str
    run_id: str | None = None
    created_at: str | None = None
    documents: list[DocumentGraph]

class TimeRange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: str
    end: str


class EntityProfile(BaseModel):
    """Cookbook-style synthesized profile; not independently verified evidence."""

    model_config = ConfigDict(extra="forbid")

    summary: str
    key_facts: list[str]
    time_range: TimeRange
