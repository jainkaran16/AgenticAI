#!/usr/bin/env python3
"""Run 50 one-sensor-at-a-time Decision Explorer diagnoses for Agent Viz."""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen


EXPERIMENT_ID = "de_sensor_sensitivity_conveyor_001"
BASELINE = {
    "temperature": 65.0,
    "vibration": 0.25,
    "pressure": 50.0,
    "rpm": 2400.0,
    "current": 60.0,
    "voltage": 330.0,
    "flow_rate": 110.0,
}
SWEEPS = {
    "temperature": [50, 60, 70, 80, 90, 100, 110, 120],
    "vibration": [0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.75, 0.90],
    "pressure": [25, 35, 45, 55, 65, 75, 85],
    "rpm": [1200, 1600, 2000, 2400, 2800, 3200, 3600],
    "current": [40, 50, 60, 70, 80, 90, 105],
    "voltage": [280, 300, 320, 340, 380, 420],
    "flow_rate": [50, 70, 90, 110, 130, 150, 170],
}
UNITS = {
    "temperature": "°C",
    "vibration": "normalized index",
    "pressure": "PSI",
    "rpm": "RPM",
    "current": "A",
    "voltage": "V",
    "flow_rate": "L/min",
}


def post_json(url: str, body: dict) -> dict:
    request = Request(url, data=json.dumps(body).encode("utf-8"),
                      headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=120) as response:
        return json.load(response)


def question_for(values: dict[str, float]) -> str:
    return (
        "Electric motor driving a conveyor belt in a manufacturing facility. Telemetry: "
        f"temperature {values['temperature']:g} °C, vibration {values['vibration']:g}, "
        f"pressure {values['pressure']:g} PSI, {values['rpm']:g} RPM, "
        f"current {values['current']:g} A, voltage {values['voltage']:g} V, "
        f"flow rate {values['flow_rate']:g} L/min. "
        "Which failure is most probable and what should we do?"
    )


def configurations() -> list[dict]:
    configs = []
    for sensor, values in SWEEPS.items():
        for value in values:
            readings = dict(BASELINE)
            readings[sensor] = float(value)
            configs.append({
                "sensor_name": sensor,
                "sensor_value": float(value),
                "sensor_unit": UNITS[sensor],
                "baseline_value": BASELINE[sensor],
                "sensor_readings": readings,
            })
    assert len(configs) == 50
    return configs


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


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()

    generated_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    run_rows, event_rows = [], []

    for number, sweep in enumerate(configurations(), 1):
        question = question_for(sweep["sensor_readings"])
        request_body = {"question": question, "dataset_type": "afrb", "data_mode": "combined", "top_k": 8}
        result = post_json(f"{args.base_url}/query", request_body)
        key = f"{EXPERIMENT_ID}:{sweep['sensor_name']}:{sweep['sensor_value']}"
        run_id = "de_sensor_" + hashlib.sha1(key.encode()).hexdigest()[:12]
        harness = result.get("harness") or {}
        agents = {a.get("agent"): a for a in harness.get("agents", []) if isinstance(a, dict)}
        evidence = harness.get("evidence") or []
        hypothesis_scores = harness.get("hypothesis_scores") or []
        configuration = {
            **sweep,
            "data_mode": "combined",
            "top_k": 8,
            "dataset_type": "afrb",
            "llm_mode": "deterministic",
            "embedding_mode": "hashing-fallback-384",
            "persona_set": "decision_explorer_default_six_agents",
        }
        record = {
            "schema_version": "1.0.0", "experiment_id": EXPERIMENT_ID, "run_id": run_id,
            "run_number": number, "input_id": f"conveyor_{sweep['sensor_name']}_{sweep['sensor_value']:g}",
            "input_text": question, "configuration": configuration,
            "final_answer": result.get("direct_answer") or result.get("final_diagnosis"),
            "final_diagnosis": result.get("final_diagnosis"),
            "predicted_label": harness.get("predicted_label"),
            "verified_label": (harness.get("verification") or {}).get("verified_label"),
            "confidence": result.get("confidence"), "review_decision": result.get("review_decision"),
            "hypothesis_scores": hypothesis_scores,
            "evidence_ids": [e.get("evidence_id") for e in evidence],
            "evidence_labels": [e.get("label") for e in evidence],
            "agent_findings": {
                name: {"finding": value.get("finding"), "finding_label": value.get("finding_label"),
                       "confidence": value.get("confidence"), "pass_number": value.get("pass_number")}
                for name, value in agents.items()
            },
            "feedback_rounds": harness.get("feedback_rounds"), "latency_ms": harness.get("latency_ms"),
            "timeline_length": len(harness.get("timeline") or []), "generated_at": generated_at,
            "source_commit": "6efdec4e1e5a13bfd01058a8f9f8d0bae4a0e330", "raw_result": result,
        }
        run_rows.append(record)

        timeline = list(harness.get("timeline") or [])
        timeline.append({"stage": "final_outcome", "agent": "human_review_coordinator",
                         "action": "final_outcome", "reason": result.get("final_diagnosis"), "status": "ok",
                         "evidence_used": record["evidence_ids"], "duration_ms": 0})
        for index, item in enumerate(timeline, 1):
            stage = str(item.get("stage") or "unknown")
            agent = item.get("agent") or "diagnostic_harness"
            payload = {
                "summary": item.get("reason") or item.get("action"), "action": item.get("action"),
                "raw_status": item.get("status"), "supporting_evidence": item.get("evidence_used") or [],
                "retrieval_count": item.get("retrieval_count", 0), "latency_ms": item.get("duration_ms"),
                "retry_count": max(0, int((agents.get(agent) or {}).get("pass_number") or 1) - 1),
                "experiment": configuration,
            }
            if agent in agents:
                payload["agent_report"] = agents[agent]
            if stage in {"initial_rag", "targeted_rag", "final_outcome"}:
                payload["evidence"] = evidence
            if stage == "final_outcome":
                payload.update({"outcome": "success", "predicted_label": record["predicted_label"],
                                "confidence": record["confidence"], "review_decision": record["review_decision"],
                                "hypothesis_scores": hypothesis_scores, "feedback_rounds": record["feedback_rounds"],
                                "answer_assessment": "not_evaluated", "configuration": configuration,
                                "experiment_id": EXPERIMENT_ID})
            event_rows.append({
                "schema_version": "2.0.0", "generator_version": "decision_explorer_sensor_experiment_v1",
                "dataset_name": "decision_explorer_sensor_sensitivity_v1", "generated_at": generated_at,
                "experiment_id": EXPERIMENT_ID, "run_id": run_id,
                "run_type": "controlled_sensor_sensitivity", "scenario": question, "configuration": configuration,
                "event_id": f"{run_id}_evt_{index:04d}",
                "parent_event_id": None if index == 1 else f"{run_id}_evt_{index - 1:04d}",
                "causal_id": f"cause_{run_id}", "timestamp": generated_at, "step_index": index,
                "agent_id": agent, "event_type": event_type(stage),
                "status": status_value(str(item.get("status") or "ok")), "root_cause_event_id": None,
                "first_failure_event_id": None, "propagated_to_event_ids": [],
                "tags": ["decision_explorer", "controlled_experiment", "sensor_sensitivity", stage],
                "payload": payload,
            })
        print(f"[{number:02d}/50] {sweep['sensor_name']:11s}={sweep['sensor_value']:7g} "
              f"-> {record['predicted_label']} ({record['confidence']})")

    (args.output_dir / "runs.jsonl").write_text(
        "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in run_rows), encoding="utf-8")
    (args.output_dir / "events.jsonl").write_text(
        "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in event_rows), encoding="utf-8")
    manifest = {
        "experiment_id": EXPERIMENT_ID, "experiment_type": "sensor_sensitivity",
        "description": "One-sensor-at-a-time sensitivity analysis across 50 conveyor-motor runs.",
        "controlled_input": "Same conveyor motor and question; one sensor changes per run while all other readings stay at the recorded baseline.",
        "baseline_readings": BASELINE,
        "factors": {name: values for name, values in SWEEPS.items()},
        "held_constant": {"dataset_type": "afrb", "data_mode": "combined", "top_k": 8,
                          "llm_mode": "deterministic", "persona_set": "decision_explorer_default_six_agents"},
        "run_count": len(run_rows), "event_count": len(event_rows),
        "runs_file": "runs.jsonl", "events_file": "events.jsonl",
        "limitations": [
            "Each run changes exactly one sensor, so the results show marginal sensitivity rather than multi-sensor interactions.",
            "No external ground-truth diagnosis is assigned; output changes describe behavior, not correctness.",
            "No LLM key was configured, so model temperature is not an active factor.",
            "The hashing embedder fallback was held constant for every run.",
        ],
    }
    (args.output_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(run_rows)} runs and {len(event_rows)} events to {args.output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
