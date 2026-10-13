#!/usr/bin/env python3
"""Add benchmark assessment metadata to existing Decision Explorer events.

Execution outcome remains untouched. Reference comparison and reasoning
observations are written only to the final_outcome payload.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path
from typing import Any


def run_id_for(question: str) -> str:
    return hashlib.sha1(question.encode("utf-8")).hexdigest()[:12]


def observations(case: dict[str, Any]) -> list[str]:
    items: list[str] = []
    if case.get("retrieval_hit_at5") is False:
        items.append("retrieval_gap")
    elif isinstance(case.get("retrieval_precision_at5"), (int, float)) and case["retrieval_precision_at5"] < 1:
        items.append("partial_retrieval_support")
    if case.get("expected_ambiguity") is True and case.get("flagged_review") is False:
        items.append("expected_ambiguity_not_escalated")
    if case.get("correct") is False and case.get("flagged_review") is False:
        items.append("reference_difference_not_escalated")
    if case.get("expected_ambiguity") is False and case.get("flagged_review") is True and case.get("correct") is True:
        items.append("cautious_review")
    return items


def enrich(input_path: Path, benchmark_path: Path, scenarios_path: Path, output_path: Path) -> tuple[int, int]:
    benchmark = json.loads(benchmark_path.read_text(encoding="utf-8"))
    scored = {item["case_id"]: item for item in benchmark.get("cases", [])}
    with scenarios_path.open(newline="", encoding="utf-8-sig") as handle:
        scenarios = list(csv.DictReader(handle))

    by_run: dict[str, dict[str, Any]] = {}
    for scenario in scenarios:
        case = scored.get(scenario["case_id"])
        if not case:
            continue
        by_run[run_id_for(scenario["question"])] = {"scenario": scenario, "case": case}

    rows = [json.loads(line) for line in input_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    changed = 0
    for row in rows:
        if row.get("event_type") != "final_outcome":
            continue
        match = by_run.get(str(row.get("run_id")))
        if not match:
            continue
        scenario, case = match["scenario"], match["case"]
        acceptable = list(case.get("acceptable") or [])
        expected = case.get("expected") or scenario.get("expected_failure_mode")
        if expected and expected not in acceptable:
            acceptable.insert(0, expected)
        payload = row.setdefault("payload", {})
        payload.update(
            {
                "answer_assessment": ("matches_reference" if case["correct"] else "reference_differs")
                    if isinstance(case.get("correct"), bool) else "not_evaluated",
                "reference_label": expected,
                "acceptable_labels": acceptable,
                "benchmark_case_id": case.get("case_id"),
                "benchmark_category": case.get("category"),
                "benchmark_source_type": case.get("source_type"),
                "expected_ambiguity": case.get("expected_ambiguity"),
                "review_requested": case.get("flagged_review"),
                "retrieval_hit_at5": case.get("retrieval_hit_at5"),
                "retrieval_precision_at5": case.get("retrieval_precision_at5"),
                "evidence_grounding": case.get("evidence_grounding"),
                "reasoning_observations": observations(case),
                "configuration": {
                    "dataset_type": "afrb",
                    "data_mode": benchmark.get("data_mode", "combined"),
                    "llm_mode": "llm" if benchmark.get("llm_available") else "deterministic",
                    "llm_provider": benchmark.get("llm_provider"),
                },
            }
        )
        changed += 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")
    return len(rows), changed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--benchmark", type=Path, required=True)
    parser.add_argument("--scenarios", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    total, changed = enrich(args.input, args.benchmark, args.scenarios, args.output)
    print(f"[OK] Events written: {total}")
    print(f"[OK] Final assessments enriched: {changed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
