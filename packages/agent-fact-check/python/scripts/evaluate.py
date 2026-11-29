"""Evaluate a JSON extraction snapshot against the human-authored gold set."""

import argparse
import json
from pathlib import Path

from fact_check_graph import evaluate_document, load_snapshot, macro_average


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("snapshot", help="ExtractionSnapshot JSON file")
    parser.add_argument(
        "--gold",
        default=str(Path(__file__).parents[1] / "data" / "gold" / "seed.json"),
        help="Gold JSON mapping document IDs to expected entities and relations",
    )
    args = parser.parse_args()

    snapshot = load_snapshot(args.snapshot)
    gold = json.loads(Path(args.gold).read_text(encoding="utf-8"))
    results = []
    missing = []
    for document in snapshot.documents:
        expected = gold.get(document.document_id)
        if expected is None:
            missing.append(document.document_id)
            continue
        result = evaluate_document(document, expected)
        results.append(result)
        print(f"{document.document_id}: {json.dumps(result, ensure_ascii=False)}")

    if missing:
        print(f"Not scored (no gold case): {', '.join(missing)}")
    if not results:
        print("No matching gold cases; no aggregate metrics.")
        return 2
    print("Macro average:")
    print(json.dumps(macro_average(results), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
