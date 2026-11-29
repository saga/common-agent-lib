"""Small provider boundary; graph logic does not depend on the Anthropic SDK."""

from collections.abc import Callable
from typing import Protocol

from .models import EntityProfile, ExtractedGraph, ResolvedClusters
from .prompts import EXTRACTION_PROMPT, RESOLVE_PROMPT, SUMMARIZE_PROMPT


class GraphExtractor(Protocol):
    def extract(self, text: str) -> ExtractedGraph: ...


class EntityResolver(Protocol):
    def resolve(self, entity_type: str, entities: list[dict[str, str]]) -> ResolvedClusters: ...


class EntitySummarizer(Protocol):\n    def summarize(\n        self, name: str, entity_type: str, excerpts: str, relations: str\n    ) -> EntityProfile: ...\n\n\nclass ClaudeGraphAdapter:
    """Anthropic Cookbook's messages.parse() integration.

    Install the optional dependency with: pip install '.[claude]'.
    The client is injected so callers control credentials, transport and lifecycle.
    """

    def __init__(
        self,
        client: object,
        extraction_model: str = "claude-haiku-5-5",
        resolution_model: str = "claude-sonnet-5-5",
        max_tokens: int = 4096,
    ) -> None:
        self.client = client
        self.extraction_model = extraction_model
        self.resolution_model = resolution_model
        self.max_tokens = max_tokens

    def extract(self, text: str) -> ExtractedGraph:
        response = self.client.messages.parse(
            model=self.extraction_model,
            max_tokens=self.max_tokens,
            messages=[{"role": "user", "content": EXTRACTION_PROMPT.format(text=text)}],
            output_format=ExtractedGraph,
        )
        if response.parsed_output is None:
            raise ValueError("Claude returned no parsed ExtractedGraph.")
        return response.parsed_output

    def resolve(self, entity_type: str, entities: list[dict[str, str]]) -> ResolvedClusters:
        unique: dict[str, str] = {}
        for entity in entities:
            unique.setdefault(entity["name"], entity["description"])
        entity_list = "\n".join(
            f"- {name}: {description}" for name, description in unique.items()
        )
        response = self.client.messages.parse(
            model=self.resolution_model,
            max_tokens=self.max_tokens,
            messages=[{
                "role": "user",
                "content": RESOLVE_PROMPT.format(
                    entity_type=entity_type, entity_list=entity_list
                ),
            }],
            output_format=ResolvedClusters,
        )
        if response.parsed_output is None:
            raise ValueError("Claude returned no parsed ResolvedClusters.")
        return response.parsed_output


class CallableGraphAdapter:
    """Adapter for non-Claude providers that can return schema-conforming JSON.

    The callable receives the prompt and the Pydantic output model. It must return
    an instance of that model or a dict accepted by model_validate().
    """

    def __init__(self, generate: Callable[[str, type], object]) -> None:
        self.generate = generate

    def extract(self, text: str) -> ExtractedGraph:
        raw = self.generate(EXTRACTION_PROMPT.format(text=text), ExtractedGraph)
        return ExtractedGraph.model_validate(raw)

    def resolve(self, entity_type: str, entities: list[dict[str, str]]) -> ResolvedClusters:
        unique: dict[str, str] = {}
        for entity in entities:
            unique.setdefault(entity["name"], entity["description"])
        entity_list = "\n".join(
            f"- {name}: {description}" for name, description in unique.items()
        )
        raw = self.generate(
            RESOLVE_PROMPT.format(entity_type=entity_type, entity_list=entity_list),
            ResolvedClusters,
        )
        return ResolvedClusters.model_validate(raw)
