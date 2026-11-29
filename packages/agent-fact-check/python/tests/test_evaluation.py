from fact_check_graph import DocumentGraph, Entity, Relation, evaluate_document


def test_relation_evaluation_detects_direction_and_predicate_errors():
    predicted = DocumentGraph(
        document_id="sample",
        chunk_id="0",
        extraction_model="test",
        entities=[
            Entity(name="A", type="ORGANIZATION", description="A"),
            Entity(name="B", type="ORGANIZATION", description="B"),
        ],
        relations=[Relation(source="B", predicate="acquired", target="A")],
    )
    gold = {
        "entities": [
            {"name": "A", "type": "ORGANIZATION"},
            {"name": "B", "type": "ORGANIZATION"},
        ],
        "relations": [
            {"source": "A", "predicate": "acquired", "target": "B"}
        ],
    }
    metrics = evaluate_document(predicted, gold)
    assert metrics["entities"]["f1"] == 1.0
    assert metrics["relations"]["f1"] == 0.0
    assert metrics["relation_endpoints"]["f1"] == 0.0
