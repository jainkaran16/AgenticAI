#!/usr/bin/env python3
"""Run a small, representative Project 2 pilot and export it as Project 1 traces.

The pilot deliberately selects one case for every AFRB scenario plus two
FailureSensorIQ polarity cases. It stores the complete Project 2 responses and
also emits Project 1's canonical event-level JSONL format.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Export a representative Project 2 pilot into Project 1")
    parser.add_argument("--project2-backend", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=Path("data/project2_pilot"))
    parser.add_argument("--trace-dir", type=Path, default=Path("data/raw/project2_pilot"))
    parser.add_argument("--cases-per-scenario", type=int, default=1)
    parser.add_argument("--top-k", type=int, default=4)
    parser.add_argument("--skip-failure-iq", action="store_true")
    return parser.parse_args()


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def select_afrb_cases(rows: list[dict[str, str]], cases_per_scenario: int = 1) -> list[dict[str, Any]]:
    selected: list[dict[str, Any]] = []
    counts: Counter[str] = Counter()
    for row in sorted(rows, key=lambda item: item.get("case_id", "")):
        scenario = row.get("scenario", "unknown")
        if counts[scenario] >= cases_per_scenario:
            continue
        counts[scenario] += 1
        case = dict(row)
        case["dataset_type"] = "afrb"
        case["data_mode"] = "real" if row.get("source_type") == "real" else "synthetic"
        selected.append(case)
    return selected


def is_negative_failure_iq(question: str) -> bool:
    return bool(re.search(r"\b(not relevant|irrelevant|least relevant|excluded)\b", question.lower()))


def select_failure_iq_cases(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    positive = next(row for row in rows if not is_negative_failure_iq(row.get("question", "")))
    negative = next(row for row in rows if is_negative_failure_iq(row.get("question", "")))
    selected: list[dict[str, Any]] = []
    for polarity, row in (("relevant", positive), ("not_relevant", negative)):
        options = [row.get(f"options/{idx}", "") for idx in range(5)]
        option_ids = [row.get(f"option_ids/{idx}", "") for idx in range(5)]
        expected_items = [
            options[idx]
            for idx in range(5)
            if row.get(f"correct/{idx}", "").strip().lower() == "true"
        ]
        choices = "; ".join(f"{option_ids[idx]}: {options[idx]}" for idx in range(5))
        selected.append(
            {
                "case_id": f"FIQ-{row.get('id')}",
                "category": f"failure_iq_{polarity}",
                "scenario": f"failure_iq_{polarity}",
                "source_type": "real",
                "dataset_type": "failure_iq",
                "data_mode": "real",
                "question": f"{row.get('question', '')} Choices: {choices}",
                "expected_failure_mode": "; ".join(expected_items),
                "acceptable_labels": json.dumps(expected_items),
                "expected_ambiguity": "False",
                "exclude_record_id": "",
                "expected_items": expected_items,
            }
        )
    return selected


def parse_json_list(value: Any) -> list[str]:
    if isinstance(value, list):
        return [str(item) for item in value]
    if not value:
        return []
    try:
        parsed = json.loads(str(value))
    except json.JSONDecodeError:
        return []
    return [str(item) for item in parsed] if isinstance(parsed, list) else []


def normalized(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def score_case(case: dict[str, Any], response: dict[str, Any]) -> dict[str, Any]:
    harness = response.get("harness", {})
    predicted = harness.get("predicted_label")
    if case["dataset_type"] == "afrb":
        acceptable = parse_json_list(case.get("acceptable_labels"))
        correct = normalized(predicted) in {normalized(item) for item in acceptable}
        reason = "predicted label matches ground truth" if correct else "predicted label does not match ground truth"
    else:
        expected_items = case.get("expected_items", [])
        answer_text = " ".join(
            [
                str(response.get("direct_answer", "")),
                str(response.get("final_diagnosis", "")),
                " ".join(str(item) for item in response.get("reasoning", []) or []),
            ]
        ).lower()
        correct = all(str(item).lower() in answer_text for item in expected_items)
        reason = "all expected answer items are present" if correct else "one or more expected answer items are missing"
    return {
        "correct": bool(correct),
        "reason": reason,
        "predicted_label": predicted,
        "expected": case.get("expected_failure_mode"),
        "review_decision": harness.get("review_decision"),
    }


def first_incorrect_agent_event(
    case: dict[str, Any], response: dict[str, Any], timeline: list[dict[str, Any]]
) -> str | None:
    if case["dataset_type"] != "afrb":
        return None
    acceptable = {normalized(item) for item in parse_json_list(case.get("acceptable_labels"))}
    agents = response.get("harness", {}).get("agents", {})
    event_by_agent: dict[str, str] = {}
    for idx, event in enumerate(timeline):
        agent = event.get("agent")
        if agent and agent not in event_by_agent:
            event_by_agent[str(agent)] = f"evt_{idx:04d}"
    for agent_key in ("diagnostic_expert", "pattern_agent", "aggressive_agent", "verification"):
        report = agents.get(agent_key) or {}
        label = report.get("finding_label")
        if label and normalized(label) not in acceptable:
            return event_by_agent.get(agent_key)
    return None


def event_type_for(stage: str, action: str) -> str:
    low = f"{stage} {action}".lower()
    if "retrieval" in low or stage in {"initial_rag", "targeted_rag"}:
        return "tool_call"
    if stage in {"verification", "evidence_check", "claim_validation", "review_gate"}:
        return "verification"
    if stage in {"phase1", "ambiguity", "final_coordinator", "numerical_analysis"}:
        return "belief_update"
    return "message"


def response_to_events(case: dict[str, Any], response: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    harness = response.get("harness", {})
    timeline = harness.get("timeline", []) or []
    score = score_case(case, response)
    run_id = f"project2_{normalized(case['case_id']).replace(' ', '_')}_{case['data_mode']}"
    final_event_id = f"evt_{len(timeline):04d}"
    root_cause_event_id = None if score["correct"] else first_incorrect_agent_event(case, response, timeline)
    if not score["correct"] and root_cause_event_id is None:
        root_cause_event_id = final_event_id
    first_failure_event_id = root_cause_event_id
    all_event_ids = [f"evt_{idx:04d}" for idx in range(len(timeline) + 1)]
    propagated = []
    if root_cause_event_id:
        root_idx = all_event_ids.index(root_cause_event_id)
        propagated = all_event_ids[root_idx + 1 :]

    expected_workflow = [str(event.get("stage", "unknown")) for event in timeline] + ["ground_truth_result"]
    base = {
        "schema_version": "project2-adapter-v1",
        "generator_version": "project2-pilot-v1",
        "dataset_name": f"project2_{case['dataset_type']}_pilot",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "run_id": run_id,
        "run_type": case.get("category"),
        "scenario": case.get("scenario"),
        "expected_workflow": expected_workflow,
        "root_cause_event_id": root_cause_event_id,
        "first_failure_event_id": first_failure_event_id,
        "propagated_to_event_ids": propagated,
        "tags": [
            "project2",
            "industrial_diagnostic",
            str(case.get("dataset_type")),
            str(case.get("source_type")),
            str(case.get("category")),
            str(case.get("scenario")),
            str(case.get("data_mode")),
        ],
    }

    events: list[dict[str, Any]] = []
    for idx, item in enumerate(timeline):
        event_id = f"evt_{idx:04d}"
        stage = str(item.get("stage", "unknown"))
        action = str(item.get("action", "unknown"))
        event_type = event_type_for(stage, action)
        payload: dict[str, Any] = {
            "summary": f"{stage}: {action} — {item.get('reason', '')}".strip(),
            "stage": stage,
            "action": action,
            "supporting_evidence": item.get("evidence_used", []),
            "retrieval_count": item.get("retrieval_count", 0),
            "latency_ms": round(float(item.get("duration_ms", 0) or 0)),
            "project2_run_id": harness.get("run_id"),
            "case_id": case.get("case_id"),
        }
        if event_type == "tool_call":
            payload["tool_name"] = action
            payload["input"] = {"question": case.get("question"), "data_mode": case.get("data_mode")}
            payload["output"] = {"evidence_used": item.get("evidence_used", [])}
        events.append(
            {
                **base,
                "event_id": event_id,
                "parent_event_id": f"evt_{idx - 1:04d}" if idx else None,
                "causal_id": root_cause_event_id if root_cause_event_id and idx > all_event_ids.index(root_cause_event_id) else None,
                "timestamp": item.get("timestamp"),
                "step_index": idx,
                "agent_id": item.get("agent"),
                "event_type": event_type,
                "status": item.get("status", "ok"),
                "payload": payload,
            }
        )

    outcome = "success" if score["correct"] else "fail"
    events.append(
        {
            **base,
            "event_id": final_event_id,
            "parent_event_id": f"evt_{len(timeline) - 1:04d}" if timeline else None,
            "causal_id": root_cause_event_id if not score["correct"] else None,
            "timestamp": (timeline[-1].get("timestamp", 0) + 0.001) if timeline else datetime.now(timezone.utc).timestamp(),
            "step_index": len(timeline),
            "agent_id": "ground_truth_evaluator",
            "event_type": "final_outcome",
            "status": "success" if score["correct"] else "failure",
            "payload": {
                "outcome": outcome,
                "failure_category": None if score["correct"] else "incorrect_diagnosis",
                "summary": score["reason"],
                "predicted_label": score["predicted_label"],
                "expected": score["expected"],
                "review_decision": score["review_decision"],
                "confidence": (harness.get("confidence") or {}).get("confidence"),
                "case_id": case.get("case_id"),
            },
        }
    )
    return events, {"run_id": run_id, **score, "steps": len(events)}


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False, default=str) + "\n", encoding="utf-8")


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row, ensure_ascii=False, default=str) + "\n" for row in rows), encoding="utf-8")


def write_selected_cases(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = ["case_id", "dataset_type", "data_mode", "source_type", "category", "scenario", "question", "expected_failure_mode"]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


async def run_pilot(args: argparse.Namespace) -> int:
    backend = args.project2_backend.resolve()
    # Resolve Project 1 destinations before temporarily entering Project 2's
    # backend directory for its local imports and data-path assumptions.
    args.output_dir = args.output_dir.resolve()
    args.trace_dir = args.trace_dir.resolve()
    scenarios_path = backend / "data" / "synthetic" / "test_scenarios.csv"
    failure_iq_path = backend / "data" / "failureiqsensor_sample.csv"
    if not scenarios_path.exists():
        raise FileNotFoundError(f"Project 2 scenario file not found: {scenarios_path}")

    cases = select_afrb_cases(read_csv(scenarios_path), args.cases_per_scenario)
    if not args.skip_failure_iq:
        cases.extend(select_failure_iq_cases(read_csv(failure_iq_path)))
    write_selected_cases(args.output_dir / "selected_cases.csv", cases)

    sys.path.insert(0, str(backend))
    previous_cwd = Path.cwd()
    os.chdir(backend)
    try:
        from services.runtime import build_runtime  # type: ignore

        runtime = build_runtime(load_afrb=True, load_failure_iq=not args.skip_failure_iq, allow_build=False)
        results: list[dict[str, Any]] = []
        summaries: list[dict[str, Any]] = []
        args.trace_dir.mkdir(parents=True, exist_ok=True)
        for index, case in enumerate(cases, 1):
            exclude = [case["exclude_record_id"]] if case.get("exclude_record_id") else []
            response = await runtime.diagnose(
                case["question"],
                case["dataset_type"],
                case["data_mode"],
                top_k=args.top_k,
                exclude_record_ids=exclude,
            )
            events, summary = response_to_events(case, response)
            write_jsonl(args.trace_dir / f"{summary['run_id']}.jsonl", events)
            results.append({"case": case, "response": response, "integration_summary": summary})
            summaries.append({**summary, "case_id": case["case_id"], "dataset_type": case["dataset_type"],
                              "category": case["category"], "scenario": case["scenario"],
                              "source_type": case["source_type"], "data_mode": case["data_mode"]})
            print(f"[{index:02d}/{len(cases)}] {case['case_id']} {case['dataset_type']} {case['scenario']} -> "
                  f"{'PASS' if summary['correct'] else 'FAIL'}")
    finally:
        os.chdir(previous_cwd)

    write_json(args.output_dir / "full_responses.json", results)
    category_counts = Counter(item["category"] for item in summaries)
    scenario_counts = Counter(item["scenario"] for item in summaries)
    dataset_counts = Counter(item["dataset_type"] for item in summaries)
    summary_doc = {
        "total_cases": len(summaries),
        "successful": sum(1 for item in summaries if item["correct"]),
        "failed": sum(1 for item in summaries if not item["correct"]),
        "datasets": dict(dataset_counts),
        "categories": dict(category_counts),
        "scenarios": dict(scenario_counts),
        "all_cases": summaries,
    }
    write_json(args.output_dir / "pilot_summary.json", summary_doc)
    print(json.dumps({key: value for key, value in summary_doc.items() if key != "all_cases"}, indent=2))
    return 0


def main() -> int:
    args = parse_args()
    return asyncio.run(run_pilot(args))


if __name__ == "__main__":
    raise SystemExit(main())
