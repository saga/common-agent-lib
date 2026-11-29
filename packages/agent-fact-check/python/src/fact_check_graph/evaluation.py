"""Per-document P/R/F1 evaluation, following the Cookbook evaluation baseline."""

from collections.abc import Iterable
from typing import Any

from .models import DocumentGraph


def precision_recall_f1(predicted: set[Any], gold: set[Any]) -> dict[str, float]:
    true_positive = len(predicted & gold)
    precision = true_positive / len(predicted) if predicted else 0.0
    recall = true_positive / len(gold) if gold else 0.0
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision + recall
        else 0.0
    )
    return {"precision": precision, "recall": recall, "f1": f1}


def evaluate_document(
    predicted: DocumentGraph,
    gold: dict[str, Any],
    aliases: dict[str, str] | None = None,
) -> dict[str, dict[str, float]]:
    """Score entities and full triples; also expose endpoint-only relation score."""
    aliases = aliases or {}

    def canon(value: str) -> str:
        return aliases.get(value.casefold().strip(), value.casefold().strip())

    predicted_entities = {
        (canon(entity.name), entity.type) for entity in predicted.entities
    }
    gold_entities = {
        (canon(item["name"]), item["type"]) for item in gold.get("entities", [])
    }
    predicted_triples = {
        (canon(rel.source), rel.predicate.casefold().strip(), canon(rel.target))
        for rel in predicted.relations
    }
    gold_triples = {
        (canon(item["source"]), item["predicate"].casefold().strip(), canon(item["target"]))
        for item in gold.get("relations", [])
    }
    predicted_endpoints = {
        (source, target) for source, _, target in predicted_triples
    }
    gold_endpoints = {
        (source, target) for source, _, target in gold_triples
    }
    predicted_predicates = {predicate for _, predicate, _ in predicted_triples}
    gold_predicates = {predicate for _, predicate, _ in gold_triples}
    return {
        "entities": precision_recall_f1(predicted_entities, gold_entities),
        "relations": precision_recall_f1(predicted_triples, gold_triples),
        "relation_endpoints": precision_recall_f1(predicted_endpoints, gold_endpoints),
        "predicates": precision_recall_f1(predicted_predicates, gold_predicates),
    }


def macro_average(results: Iterable[dict[str, dict[str, float]]]) -> dict[str, dict[str, float]]:
    rows = list(results)
    if not rows:
        return {}
    metric_names = rows[0].keys()
    return {
        metric: {
            field: sum(row[metric][field] for row in rows) / len(rows)
            for field in ("precision", "recall", "f1")
        }
        for metric in metric_names
    }
