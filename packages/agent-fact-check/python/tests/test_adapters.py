from types import SimpleNamespace

from fact_check_graph import (
    CallableGraphAdapter,
    ClaudeGraphAdapter,
    Entity,
    EntityProfile,
    ExtractedGraph,
    ResolvedClusters,
)


class FakeMessages:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def parse(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(parsed_output=self.responses.pop(0))


def test_claude_adapter_uses_messages_parse_for_all_cookbook_stages():
    extracted = ExtractedGraph(
        entities=[Entity(name="NASA", type="ORGANIZATION", description="Space agency")],
        relations=[],
    )
    resolved = ResolvedClusters(clusters=[])
    profile = EntityProfile(
        summary="NASA profile",
        key_facts=["US space agency"],
        time_range={"start": "1958", "end": "ongoing"},
    )
    messages = FakeMessages([extracted, resolved, profile])
    adapter = ClaudeGraphAdapter(SimpleNamespace(messages=messages))

    assert adapter.extract("NASA is a US space agency.") == extracted
    assert adapter.resolve("ORGANIZATION", [
        {"name": "NASA", "description": "Space agency"}
    ]) == resolved
    assert adapter.summarize("NASA", "ORGANIZATION", "NASA excerpt", "") == profile

    assert [call["output_format"] for call in messages.calls] == [
        ExtractedGraph, ResolvedClusters, EntityProfile
    ]
    assert messages.calls[0]["model"] == "claude-haiku-5-5"
    assert messages.calls[1]["model"] == "claude-sonnet-5-5"


def test_callable_adapter_reuses_same_pydantic_schemas():
    def generate(prompt, output_model):
        if output_model is ExtractedGraph:
            return {"entities": [], "relations": []}
        if output_model is ResolvedClusters:
            return {"clusters": []}
        if output_model is EntityProfile:
            return {
                "summary": "Profile",
                "key_facts": ["Fact"],
                "time_range": {"start": "unknown", "end": "ongoing"},
            }
        raise AssertionError(output_model)

    adapter = CallableGraphAdapter(generate)
    assert adapter.extract("text") == ExtractedGraph(entities=[], relations=[])
    assert adapter.resolve("PERSON", []) == ResolvedClusters(clusters=[])
    assert adapter.summarize("X", "PERSON", "excerpt", "").summary == "Profile"
