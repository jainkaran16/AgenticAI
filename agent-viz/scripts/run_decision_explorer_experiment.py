#!/usr/bin/env python3
"""Run a controlled Decision Explorer retrieval experiment and export Agent Viz traces."""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen


QUESTION = (
    "Electric motor driving a conveyor belt in a manufacturing facility. Telemetry: "
    "temperature 82.5 °C, vibration 0.782, pressure 49.4 PSI, 2461 RPM, "
    "current 72.6 A, voltage 324.8 V, flow rate 92.1 L/min. "
    "Which failure is most probable and what should we do?"
)


def post_json(url: str, body: dict) -> dict:
    request = Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=120) as response:
        return json.load(response)


def event_type(stage: str) -> str:
    if stage in {"initial_rag", "targeted_rag"}:
        return "tool_call"
    if stage in {"numerical_analysis", "ambiguity"}:
        return "belief_update"
    if stage in {"verification", "evidence_check", "claim_validation", "review_gate"}:
        return "verification"
    if stage == "final_outcome":
        return "final_outcome"
    if stage in {"phase1", "final_coordinator"}:
        return "action"
    return "message"


def status_value(raw: str) -> str:
    return "failure" if raw in {"error", "failed", "failure", "timeout"} else "success"


def configurations() -> list[dict]:
    # 3 retrieval modes × 17 evidence limits = 51. Drop one corner to produce exactly 50.
    configs = [
        {"data_mode": mode, "top_k": top_k}
        for mode in ("real", "synthetic", "combined")
        for top_k in range(4, 21)
    ]
    return [c for c in configs if c != {"data_mode": "combined", "top_k": 20}]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()

    generated_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    experiment_id = "de_retrieval_sensitivity_conveyor_001"
    args.output_dir.mkdir(parents=True, exist_ok=True)
    runs_path = args.output_dir / "runs.jsonl"
    events_path = args.output_dir / "events.jsonl"
    manifest_path = args.output_dir / "manifest.json"

    run_rows: list[dict] = []
    event_rows: list[dict] = []
    for number, config in enumerate(configurations(), 1):
        request_body = {
            "question": QUESTION,
            "dataset_type": "afrb",
            **config,
        }
        result = post_json(f"{args.base_url}/query", request_body)
        key = f"{experiment_id}:{config['data_mode']}:{config['top_k']}"
        run_id = "de_exp_" + hashlib.sha1(key.encode()).hexdigest()[:12]
        harness = result.get("harness") or {}
        agents = {a.get("agent"): a for a in harness.get("agents", []) if isinstance(a, dict)}
        evidence = harness.get("evidence") or []
        hypothesis_scores = harness.get("hypothesis_scores") or []
        record = {
            "schema_version": "1.0.0",
            "experiment_id": experiment_id,
            "run_id": run_id,
            "run_number": number,
            "input_id": "conveyor_motor_case_001",
            "input_text": QUESTION,
            "configuration": {
                **config,
                "dataset_type": "afrb",
                "llm_mode": "deterministic",
                "embedding_mode": "hashing-fallback-384",
                "persona_set": "decision_explorer_default_six_agents",
            },
            "final_answer": result.get("direct_answer") or result.get("final_diagnosis"),
            "final_diagnosis": result.get("final_diagnosis"),
            "predicted_label": harness.get("predicted_label"),
            "verified_label": (harness.get("verification") or {}).get("verified_label"),
            "confidence": result.get("confidence"),
            "review_decision": result.get("review_decision"),
            "hypothesis_scores": hypothesis_scores,
            "evidence_ids": [e.get("evidence_id") for e in evidence],
            "evidence_labels": [e.get("label") for e in evidence],
            "agent_findings": {
                key: {
                    "finding": value.get("finding"),
                    "finding_label": value.get("finding_label"),
                    "confidence": value.get("confidence"),
                    "pass_number": value.get("pass_number"),
                }
                for key, value in agents.items()
            },
            "feedback_rounds": harness.get("feedback_rounds"),
            "latency_ms": harness.get("latency_ms"),
            "timeline_length": len(harness.get("timeline") or []),
            "generated_at": generated_at,
            "source_commit": "6efdec4e1e5a13bfd01058a8f9f8d0bae4a0e330",
            "raw_result": result,
        }
        run_rows.append(record)

        timeline = list(harness.get("timeline") or [])
        timeline.append({
            "stage": "final_outcome",
            "agent": "human_review_coordinator",
            "action": "final_outcome",
            "reason": result.get("final_diagnosis"),
            "status": "ok",
            "evidence_used": record["evidence_ids"],
            "duration_ms": 0,
        })
        for index, item in enumerate(timeline, 1):
            stage = str(item.get("stage") or "unknown")
            agent = item.get("agent") or "diagnostic_harness"
            payload = {
                "summary": item.get("reason") or item.get("action"),
                "action": item.get("action"),
                "raw_status": item.get("status"),
                "supporting_evidence": item.get("evidence_used") or [],
                "retrieval_count": item.get("retrieval_count", 0),
                "latency_ms": item.get("duration_ms"),
                "retry_count": max(0, int((agents.get(agent) or {}).get("pass_number") or 1) - 1),
                "experiment": record["configuration"],
            }
            if agent in agents:
                payload["agent_report"] = agents[agent]
            if stage in {"initial_rag", "targeted_rag", "final_outcome"}:
                payload["evidence"] = evidence
            if stage == "final_outcome":
                payload.update({
                    "outcome": "success",
                    "predicted_label": record["predicted_label"],
                    "confidence": record["confidence"],
                    "review_decision": record["review_decision"],
                    "hypothesis_scores": hypothesis_scores,
                    "feedback_rounds": record["feedback_rounds"],
                    "answer_assessment": "not_evaluated",
                    "configuration": record["configuration"],
                    "experiment_id": experiment_id,
                })
            event_rows.append({
                "schema_version": "2.0.0",
                "generator_version": "decision_explorer_experiment_v1",
                "dataset_name": "decision_explorer_retrieval_experiment_v1",
                "generated_at": generated_at,
                "experiment_id": experiment_id,
                "run_id": run_id,
                "run_type": "controlled_retrieval_sensitivity",
                "scenario": QUESTION,
                "configuration": record["configuration"],
                "event_id": f"{run_id}_evt_{index:04d}",
                "parent_event_id": None if index == 1 else f"{run_id}_evt_{index - 1:04d}",
                "causal_id": f"cause_{run_id}",
                "timestamp": generated_at,
                "step_index": index,
                "agent_id": agent,
                "event_type": event_type(stage),
                "status": status_value(str(item.get("status") or "ok")),
                "root_cause_event_id": None,
                "first_failure_event_id": None,
                "propagated_to_event_ids": [],
                "tags": ["decision_explorer", "controlled_experiment", stage],
                "payload": payload,
            })
        print(f"[{number:02d}/50] {config['data_mode']:9s} top_k={config['top_k']:2d} -> "
              f"{record['predicted_label']} ({record['confidence']})")

    runs_path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in run_rows), encoding="utf-8")
    events_path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in event_rows), encoding="utf-8")
    manifest = {
        "experiment_id": experiment_id,
        "description": "Same industrial input across 50 unique retrieval configurations.",
        "controlled_input": QUESTION,
        "factors": {"data_mode": ["real", "synthetic", "combined"], "top_k": list(range(4, 21))},
        "run_count": len(run_rows),
        "event_count": len(event_rows),
        "runs_file": runs_path.name,
        "events_file": events_path.name,
        "limitations": [
            "Decision Explorer currently fixes agent personas in code.",
            "No LLM key was configured, so model temperature is not an active factor.",
            "The local run used the repository's supported deterministic hashing embedder fallback because the shipped FAISS indexes crash on this macOS environment.",
        ],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(run_rows)} runs and {len(event_rows)} events to {args.output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
