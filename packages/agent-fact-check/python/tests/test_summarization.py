from fact_check_graph import (
    DocumentGraph,
    Entity,
    EntityProfile,
    Relation,
    ResolvedClusters,
    Cluster,
    build_graph,
    resolve_entity_clusters,
    summarize_entity,
)


class FakeResolver:
    def resolve(self, entity_type, entities):
        return ResolvedClusters(
            clusters=[Cluster(canonical=item["name"], aliases=[item["name"]]) for item in entities]
        )


class FakeSummarizer:
    def summarize(self, name, entity_type, excerpts, relations):
        assert "Source document 1" in excerpts
        assert "A --owns--> B" in relations
        return EntityProfile(
            summary=f"{name} profile",
            key_facts=["A owns B"],
            time_range={"start": "2024", "end": "ongoing"},
        )


def test_entity_summary_uses_source_excerpts_and_graph_relations():
    document = DocumentGraph(
        document_id="doc-1",
        chunk_id="0",
        extraction_model="test",
        entities=[
            Entity(name="A", type="ORGANIZATION", description="Company A"),
            Entity(name="B", type="ORGANIZATION", description="Company B"),
        ],
        relations=[Relation(source="A", predicate="owns", target="B")],
    )
    aliases, canonical = resolve_entity_clusters([document], FakeResolver())
    graph = build_graph([document], aliases, canonical)
    profile = summarize_entity(
        graph,
        "A",
        {"doc-1": "Source document 1: Company A owns Company B."},
        FakeSummarizer(),
        profile_provenance={"provider": "anthropic", "model": "claude-sonnet-5-5", "prompt_version": "entity-profile-v1"},
    )
    assert profile.summary == "A profile"
    assert graph.nodes["ORGANIZATION::A"]["profile_source_documents"] == ["doc-1"]
    assert graph.nodes["ORGANIZATION::A"]["profile"]["key_facts"] == ["A owns B"]
    assert graph.nodes["ORGANIZATION::A"]["profile_provenance"]["model"] == "claude-sonnet-5-5"
