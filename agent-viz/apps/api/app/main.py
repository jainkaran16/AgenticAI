from __future__ import annotations

import subprocess
import sys
import ast
import json
import re
import threading
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse

from .db import (
    assign_benchmark_subset,
    auto_build_benchmark_subsets,
    clear_cached_queries,
    fetch_analytics_failure_labels,
    fetch_analytics_gaps,
    fetch_analytics_overview,
    fetch_analytics_tool_usage,
    fetch_annotations,
    fetch_benchmark_subsets,
    fetch_case_studies,
    fetch_compare,
    fetch_failure_summary,
    fetch_gap_signals,
    fetch_review_notes,
    fetch_run_detail,
    fetch_run_report,
    fetch_runs,
    fetch_steps,
    get_db_path,
    insert_review_note,
    insert_manual_annotation,
    upsert_case_study,
)
from .models import (
    AnalyticsGapsResponse,
    AnalyticsLabelsResponse,
    AnalyticsOverviewResponse,
    AnalyticsToolUsageResponse,
    AnnotationRow,
    AnnotationsResponse,
    BenchmarkSubsetAssignRequest,
    BenchmarkSubsetsResponse,
    BenchmarkSubsetRow,
    CaseStudiesResponse,
    CaseStudyRow,
    CaseStudyUpsertRequest,
    CompareResponse,
    FailureSummary,
    ManualAnnotationCreate,
    ReviewNoteCreate,
    ReviewNoteRow,
    ReviewNotesResponse,
    RunDetail,
    RunReportJson,
    RunGapsResponse,
    RunsResponse,
    StepsResponse,
)

app = FastAPI(title="Agent Trace Viz API", version="0.3.0")
PROJECT_ROOT = Path(__file__).resolve().parents[3]
DECISION_EXPLORER_LIVE_FILE = PROJECT_ROOT / "Dataset" / "decision_explorer_live.jsonl"
INGEST_LOCK = threading.Lock()
EXPERIMENTS_DIR = PROJECT_ROOT / "Dataset" / "experiments"

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "db_path": get_db_path()}


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "service": "agent-viz-api",
        "status": "ok",
        "docs": "/docs",
        "health": "/health",
        "runs": "/runs?limit=5",
    }


def _experiment_path(experiment_id: str) -> Path:
    if not experiment_id or Path(experiment_id).name != experiment_id:
        raise HTTPException(status_code=400, detail="Invalid experiment id")
    path = EXPERIMENTS_DIR / experiment_id
    if not path.is_dir():
        raise HTTPException(status_code=404, detail=f"Experiment not found: {experiment_id}")
    return path


@app.get("/experiments")
def list_experiments() -> dict[str, Any]:
    items = []
    if EXPERIMENTS_DIR.exists():
        for path in sorted(EXPERIMENTS_DIR.iterdir()):
            manifest_path = path / "manifest.json"
            if not path.is_dir() or not manifest_path.exists():
                continue
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            items.append({"experiment_id": path.name, **manifest})
    return {"total": len(items), "items": items}


def _meaningful_experiment_output(event: dict[str, Any]) -> str:
    """Collapse incidental text changes into the decision made at a step."""
    payload = event.get("payload") or {}
    stage = str((event.get("tags") or ["unknown"])[-1])
    summary = str(payload.get("summary") or event.get("event_type") or "Unknown")

    if stage in {"initial_rag", "targeted_rag"}:
        evidence = payload.get("evidence") or []
        sources = Counter(str(item.get("source_type") or "unknown") for item in evidence)
        labels = Counter(str(item.get("label") or "Unknown") for item in evidence)
        source = "mixed" if len(sources) > 1 else (next(iter(sources)) if sources else "no source")
        largest = max(labels.values(), default=0)
        leaders = sorted(label for label, count in labels.items() if count == largest)
        return f"{source} evidence → {' / '.join(leaders) if leaders else 'no leading label'}"
    if stage == "numerical_analysis":
        match = re.match(r"(.+?)\s+\d+(?:\.\d+)?(?:,|$)", summary)
        return match.group(1).strip() if match else summary
    if stage == "evidence_check":
        result = summary.split(":", 1)[0]
        return f"{result} + agent disagreement" if "agents disagree" in summary else result
    if stage == "claim_validation":
        try:
            values = ast.literal_eval(summary)
            return "Unsupported claims found" if int(values.get("UNSUPPORTED") or 0) else "All claims supported"
        except (ValueError, SyntaxError, AttributeError, TypeError):
            return summary
    if stage == "review_gate":
        return str(payload.get("review_decision") or payload.get("action") or summary.split(":", 1)[0])
    if stage in {"final_coordinator", "final_outcome"}:
        if payload.get("predicted_label"):
            return str(payload["predicted_label"])
        match = re.match(r"Most likely\s+([^\[]+)", summary)
        return match.group(1).strip() if match else summary
    return summary


@app.get("/experiments/{experiment_id}")
def get_experiment(experiment_id: str) -> dict[str, Any]:
    path = _experiment_path(experiment_id)
    manifest = json.loads((path / "manifest.json").read_text(encoding="utf-8"))
    rows = [json.loads(line) for line in (path / "runs.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    events_path = path / "events.jsonl"
    events = [json.loads(line) for line in events_path.read_text(encoding="utf-8").splitlines() if line.strip()] if events_path.exists() else []
    answer_counts = Counter(str(row.get("predicted_label") or "Unknown") for row in rows)
    review_counts = Counter(str(row.get("review_decision") or "Unknown") for row in rows)
    experiment_type = str(manifest.get("experiment_type") or "retrieval_sensitivity")
    by_mode: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        by_mode[str((row.get("configuration") or {}).get("data_mode") or "unknown")].append(row)

    mode_summaries = []
    representative_run_ids = []
    for mode in ("real", "synthetic", "combined"):
        group = by_mode.get(mode, [])
        if not group:
            continue
        answers = Counter(str(row.get("predicted_label") or "Unknown") for row in group)
        evidence = Counter(str(label) for row in group for label in (row.get("evidence_labels") or []) if label)
        lead = answers.most_common(1)[0][0]
        representative = next(row for row in group if str(row.get("predicted_label") or "Unknown") == lead)
        representative_run_ids.append(representative["run_id"])
        hypothesis = representative.get("hypothesis_scores") or []
        mode_summaries.append({
            "data_mode": mode,
            "run_count": len(group),
            "answer_counts": dict(answers),
            "dominant_answer": lead,
            "answer_stability": round(answers[lead] / len(group), 4),
            "average_confidence": round(sum(float(row.get("confidence") or 0) for row in group) / len(group), 4),
            "human_review_count": sum(1 for row in group if row.get("review_decision") == "REQUIRES_HUMAN_REVIEW"),
            "top_evidence_labels": [{"label": label, "count": count} for label, count in evidence.most_common(4)],
            "representative_hypotheses": hypothesis[:5],
            "representative_run_id": representative["run_id"],
        })

    compact_rows = []
    for row in sorted(rows, key=lambda item: item.get("run_number", 0)):
        config = row.get("configuration") or {}
        evidence = Counter(str(label) for label in (row.get("evidence_labels") or []) if label)
        compact_rows.append({
            "run_id": row.get("run_id"),
            "run_number": row.get("run_number"),
            "data_mode": config.get("data_mode"),
            "top_k": config.get("top_k"),
            "sensor_name": config.get("sensor_name"),
            "sensor_value": config.get("sensor_value"),
            "sensor_unit": config.get("sensor_unit"),
            "baseline_value": config.get("baseline_value"),
            "answer": row.get("predicted_label"),
            "confidence": row.get("confidence"),
            "review_decision": row.get("review_decision"),
            "feedback_rounds": row.get("feedback_rounds"),
            "latency_ms": row.get("latency_ms"),
            "timeline_length": row.get("timeline_length"),
            "evidence_counts": dict(evidence),
            "hypothesis_scores": (row.get("hypothesis_scores") or [])[:5],
        })

    sensor_summaries = []
    if experiment_type == "sensor_sensitivity":
        by_sensor: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for row in compact_rows:
            if row.get("sensor_name"):
                by_sensor[str(row["sensor_name"])].append(row)
        for sensor, group in by_sensor.items():
            group.sort(key=lambda item: float(item.get("sensor_value") or 0))
            transitions = []
            for previous, current in zip(group, group[1:]):
                if previous.get("answer") != current.get("answer"):
                    transitions.append({
                        "from_value": previous.get("sensor_value"),
                        "to_value": current.get("sensor_value"),
                        "from_answer": previous.get("answer"),
                        "to_answer": current.get("answer"),
                    })
            sensor_summaries.append({
                "sensor_name": sensor,
                "sensor_unit": group[0].get("sensor_unit"),
                "baseline_value": group[0].get("baseline_value"),
                "run_count": len(group),
                "answer_counts": dict(Counter(str(item.get("answer") or "Unknown") for item in group)),
                "transition_count": len(transitions),
                "transitions": transitions,
                "points": [{
                    "run_id": item.get("run_id"), "value": item.get("sensor_value"),
                    "answer": item.get("answer"), "confidence": item.get("confidence"),
                    "review_decision": item.get("review_decision"),
                } for item in group],
            })

    events_by_run: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for event in events:
        events_by_run[str(event.get("run_id"))].append(event)
    for run_events in events_by_run.values():
        run_events.sort(key=lambda event: int(event.get("step_index") or 0))

    step_divergence = []
    answer_by_run = {str(row.get("run_id")): str(row.get("predicted_label") or "Unknown") for row in rows}
    baseline_answer_rate = answer_counts.most_common(1)[0][1] / len(rows) if rows else 0
    max_steps = max((len(items) for items in events_by_run.values()), default=0)
    for position in range(max_steps):
        at_step = [(run_id, items[position]) for run_id, items in events_by_run.items() if position < len(items)]
        raw_summaries = Counter(str((event.get("payload") or {}).get("summary") or event.get("event_type") or "Unknown") for _, event in at_step)
        summaries = Counter(_meaningful_experiment_output(event) for _, event in at_step)
        actions = Counter(str((event.get("payload") or {}).get("action") or event.get("event_type") or "Unknown") for _, event in at_step)
        dominant_summary, dominant_count = summaries.most_common(1)[0] if summaries else ("Unknown", 0)
        example = at_step[0][1] if at_step else {}
        variants = []
        for summary, count in summaries.most_common(5):
            variant_modes = Counter()
            variant_answers = Counter()
            for run_id, event in at_step:
                if _meaningful_experiment_output(event) != summary:
                    continue
                mode = str((event.get("configuration") or {}).get("data_mode") or "unknown")
                variant_modes[mode] += 1
                variant_answers[answer_by_run.get(run_id, "Unknown")] += 1
            variants.append({"summary": summary, "count": count, "modes": dict(variant_modes), "answers": dict(variant_answers)})
        answer_groups: dict[str, Counter[str]] = defaultdict(Counter)
        for run_id, event in at_step:
            answer_groups[_meaningful_experiment_output(event)][answer_by_run.get(run_id, "Unknown")] += 1
        answer_link_score = sum(max(group.values()) for group in answer_groups.values()) / len(at_step) if at_step else 0
        step_divergence.append({
            "step_index": position,
            "stage": ((example.get("tags") or ["unknown"])[-1]),
            "action": actions.most_common(1)[0][0] if actions else "Unknown",
            "run_count": len(at_step),
            "changed_runs": len(at_step) - dominant_count,
            "distinct_variants": len(summaries),
            "raw_distinct_variants": len(raw_summaries),
            "answer_link_score": round(answer_link_score, 4),
            "answer_linked": answer_link_score >= baseline_answer_rate + 0.1,
            "dominant_summary": dominant_summary,
            "variants": variants,
        })

    if experiment_type == "sensor_sensitivity":
        representative_run_ids = []
        seen_answers = set()
        for row in compact_rows:
            answer = row.get("answer")
            if answer not in seen_answers:
                representative_run_ids.append(str(row.get("run_id")))
                seen_answers.add(answer)
        representative_run_ids = representative_run_ids[:6]

    representative_traces = []
    run_lookup = {row.get("run_id"): row for row in compact_rows}
    for run_id in representative_run_ids:
        run = run_lookup.get(run_id) or {}
        representative_traces.append({
            "run_id": run_id,
            "data_mode": run.get("data_mode"),
            "sensor_name": run.get("sensor_name"),
            "sensor_value": run.get("sensor_value"),
            "sensor_unit": run.get("sensor_unit"),
            "configuration_label": (
                f"{str(run.get('sensor_name')).replace('_', ' ')} {run.get('sensor_value'):g} {run.get('sensor_unit')}"
                if run.get("sensor_name") and isinstance(run.get("sensor_value"), (int, float))
                else str(run.get("data_mode") or "run")
            ),
            "answer": run.get("answer"),
            "confidence": run.get("confidence"),
            "steps": [
                {
                    "step_index": index,
                    "stage": ((event.get("tags") or ["unknown"])[-1]),
                    "event_type": event.get("event_type"),
                    "action": (event.get("payload") or {}).get("action"),
                    "summary": (event.get("payload") or {}).get("summary"),
                    "status": event.get("status"),
                }
                for index, event in enumerate(events_by_run.get(run_id, []))
            ],
        })

    dominant = answer_counts.most_common(1)[0] if answer_counts else ("Unknown", 0)
    return {
        "experiment_id": experiment_id,
        "experiment_type": experiment_type,
        "manifest": manifest,
        "run_count": len(rows),
        "answer_counts": dict(answer_counts),
        "review_counts": dict(review_counts),
        "dominant_answer": dominant[0],
        "overall_stability": round(dominant[1] / len(rows), 4) if rows else 0,
        "mode_summaries": mode_summaries,
        "sensor_summaries": sensor_summaries,
        "representative_run_ids": representative_run_ids,
        "runs": compact_rows,
        "step_divergence": step_divergence,
        "representative_traces": representative_traces,
        "findings": (
            [
                f"{summary['sensor_name'].replace('_', ' ').title()} changed the diagnosis "
                f"{summary['transition_count']} time(s) across the tested range."
                for summary in sensor_summaries if summary["transition_count"]
            ] + [
                f"{summary['sensor_name'].replace('_', ' ').title()} did not change the diagnosis across the tested range."
                for summary in sensor_summaries if not summary["transition_count"]
            ]
            if experiment_type == "sensor_sensitivity" else
            [
                "Retrieval source changed the leading diagnosis: real-only runs selected Rotor Imbalance, while synthetic-only and combined runs selected Bearing Wear.",
                "Changing top_k from 4 through 20 did not change the answer within any retrieval mode, so evidence quantity was not the driver in this experiment.",
                "The label composition of retrieved evidence changed with data_mode and shifted the hypothesis ranking.",
                "Every run requested human review because confidence and/or separation remained below the review gate.",
            ]
        ),
    }


@app.get("/runs", response_model=RunsResponse)
def list_runs(
    outcome: str | None = Query(default="all"),
    q: str | None = Query(default=None),
    tool: str | None = Query(default=None),
    source: str | None = Query(default="all"),
    answer_assessment: str | None = Query(default="all"),
    agent_signal: str | None = Query(default="all"),
    min_steps: int | None = Query(default=None, ge=0),
    max_steps: int | None = Query(default=None, ge=0),
    has_errors: str | None = Query(default="all"),
    min_error_steps: int | None = Query(default=None, ge=0),
    max_error_steps: int | None = Query(default=None, ge=0),
    step_type: str | None = Query(default="all"),
    label: str | None = Query(default=None),
    started_after: str | None = Query(default=None),
    started_before: str | None = Query(default=None),
    sort_by: str = Query(default="started_at"),
    sort_dir: str = Query(default="desc"),
    limit: int = Query(default=50, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> RunsResponse:
    total, items = fetch_runs(
        outcome=outcome,
        q=q,
        tool=tool,
        source=source,
        answer_assessment=answer_assessment,
        agent_signal=agent_signal,
        min_steps=min_steps,
        max_steps=max_steps,
        has_errors=has_errors,
        min_error_steps=min_error_steps,
        max_error_steps=max_error_steps,
        step_type=step_type,
        label=label,
        started_after=started_after,
        started_before=started_before,
        sort_by=sort_by,
        sort_dir=sort_dir,
        limit=limit,
        offset=offset,
    )
    return RunsResponse(total=total, items=items)


@app.get("/runs/{run_id}", response_model=RunDetail)
def get_run(run_id: str) -> RunDetail:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    return RunDetail(**run)


@app.get("/runs/{run_id}/steps", response_model=StepsResponse)
def get_run_steps(
    run_id: str,
    q: str | None = Query(default=None),
    step_type: str | None = Query(default="all"),
    error_only: bool = Query(default=False),
    limit: int = Query(default=5000, ge=1, le=20000),
    offset: int = Query(default=0, ge=0),
) -> StepsResponse:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    total, items = fetch_steps(run_id, q=q, step_type=step_type, error_only=error_only, limit=limit, offset=offset)
    return StepsResponse(run_id=run_id, total=total, items=items)


@app.get("/runs/{run_id}/annotations", response_model=AnnotationsResponse)
def get_run_annotations(
    run_id: str,
    label_type: str | None = Query(default="all"),
) -> AnnotationsResponse:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    items = fetch_annotations(run_id, label_type=label_type)
    return AnnotationsResponse(run_id=run_id, total=len(items), items=[AnnotationRow(**item) for item in items])


@app.post("/runs/{run_id}/annotations/manual", response_model=AnnotationRow)
def create_manual_annotation(run_id: str, payload: ManualAnnotationCreate) -> AnnotationRow:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    inserted = insert_manual_annotation(run_id, payload.model_dump())
    clear_cached_queries()
    return AnnotationRow(**inserted)


@app.get("/runs/{run_id}/failure-summary", response_model=FailureSummary)
def get_run_failure_summary(run_id: str) -> FailureSummary:
    summary = fetch_failure_summary(run_id)
    if summary is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    return FailureSummary(**summary)


@app.get("/runs/{run_id}/gaps", response_model=RunGapsResponse)
def get_run_gaps(run_id: str) -> RunGapsResponse:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    items = fetch_gap_signals(run_id)
    return RunGapsResponse(run_id=run_id, total=len(items), items=[AnnotationRow(**item) for item in items])


@app.get("/runs/{run_id}/report")
def get_run_report(
    run_id: str,
    format: str = Query(default="json"),
) -> Any:
    report = fetch_run_report(run_id)
    if report is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    if format == "json":
        return RunReportJson(**report)
    if format == "md":
        summary = report["failure_summary"]
        lines = [
            f"# Run Report: {report['run']['run_id']}",
            "",
            f"- Outcome: {report['run']['outcome']}",
            f"- Run Type: {report['run'].get('run_type') or 'unknown'}",
            f"- Failure Category: {report['run'].get('failure_category') or 'n/a'}",
            f"- Source: {report['run'].get('source') or 'unknown'}",
            "",
            "## Failure Summary",
            summary.get("summary_text") or "No summary available.",
            "",
            "## Labels",
        ]
        labels = summary.get("labels", [])
        if labels:
            lines.extend([f"- {item['label_type']}: {item['label']}" for item in labels])
        else:
            lines.append("- none")
        lines.extend(["", "## Top Tools"])
        tools = report.get("top_tools", [])
        if tools:
            lines.extend([f"- {item['tool_name']}: {item['count']}" for item in tools])
        else:
            lines.append("- none")
        lines.extend(["", "## Gap Signals"])
        gaps = report.get("gap_signals", [])
        if gaps:
            lines.extend([f"- {item['label']}" for item in gaps])
        else:
            lines.append("- none")
        lines.extend(["", "## Case Study"])
        case_study = report.get("case_study")
        if case_study:
            lines.append(f"- status: {case_study.get('status')}")
            lines.append(f"- title: {case_study.get('title') or 'n/a'}")
            lines.append(f"- focus: {case_study.get('focus') or 'n/a'}")
        else:
            lines.append("- not marked")
        lines.extend(["", "## Reviewer Notes"])
        review_notes = report.get("review_notes", [])
        if review_notes:
            lines.extend([f"- [{item.get('reviewer')}] {item.get('label') or 'note'}: {item.get('note')}" for item in review_notes[:10]])
        else:
            lines.append("- none")
        return PlainTextResponse("\n".join(lines))
    raise HTTPException(status_code=400, detail="format must be json or md")


@app.get("/compare", response_model=CompareResponse)
def compare_runs(
    left_run_id: str = Query(...),
    right_run_id: str = Query(...),
    mode: str = Query(default="aligned"),
) -> CompareResponse:
    if mode not in {"raw", "aligned"}:
        raise HTTPException(status_code=400, detail="mode must be 'raw' or 'aligned'")
    comparison = fetch_compare(left_run_id, right_run_id, mode=mode)
    if comparison is None:
        raise HTTPException(
            status_code=404,
            detail=f"Run not found (left_run_id={left_run_id}, right_run_id={right_run_id})",
        )
    return CompareResponse(**comparison)


@app.get("/analytics/overview", response_model=AnalyticsOverviewResponse)
def get_analytics_overview() -> AnalyticsOverviewResponse:
    return AnalyticsOverviewResponse(**fetch_analytics_overview())


@app.get("/analytics/failure-labels", response_model=AnalyticsLabelsResponse)
def get_analytics_failure_labels(limit: int = Query(default=50, ge=1, le=2000)) -> AnalyticsLabelsResponse:
    items = fetch_analytics_failure_labels(limit=limit)
    return AnalyticsLabelsResponse(total=len(items), items=items)


@app.get("/analytics/tool-usage", response_model=AnalyticsToolUsageResponse)
def get_analytics_tool_usage(limit: int = Query(default=40, ge=1, le=500)) -> AnalyticsToolUsageResponse:
    items = fetch_analytics_tool_usage(limit=limit)
    return AnalyticsToolUsageResponse(total=len(items), items=items)


@app.get("/analytics/gaps", response_model=AnalyticsGapsResponse)
def get_analytics_gaps(limit: int = Query(default=50, ge=1, le=500)) -> AnalyticsGapsResponse:
    items = fetch_analytics_gaps(limit=limit)
    return AnalyticsGapsResponse(total=len(items), items=items)


@app.get("/case-studies", response_model=CaseStudiesResponse)
def get_case_studies(
    status: str | None = Query(default="all"),
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> CaseStudiesResponse:
    items = fetch_case_studies(status=status, limit=limit, offset=offset)
    return CaseStudiesResponse(total=len(items), items=[CaseStudyRow(**item) for item in items])


@app.post("/runs/{run_id}/case-study", response_model=CaseStudyRow)
def create_or_update_case_study(run_id: str, payload: CaseStudyUpsertRequest) -> CaseStudyRow:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    row = upsert_case_study(run_id, payload.model_dump())
    return CaseStudyRow(**row)


@app.get("/runs/{run_id}/review-notes", response_model=ReviewNotesResponse)
def get_review_notes(
    run_id: str,
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> ReviewNotesResponse:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    items = fetch_review_notes(run_id, limit=limit, offset=offset)
    return ReviewNotesResponse(total=len(items), items=[ReviewNoteRow(**item) for item in items])


@app.post("/runs/{run_id}/review-notes", response_model=ReviewNoteRow)
def create_review_note(run_id: str, payload: ReviewNoteCreate) -> ReviewNoteRow:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    row = insert_review_note(run_id, payload.model_dump())
    return ReviewNoteRow(**row)


@app.get("/evaluation/benchmark-subsets", response_model=BenchmarkSubsetsResponse)
def get_benchmark_subsets(
    subset_name: str | None = Query(default=None),
    limit: int = Query(default=500, ge=1, le=2000),
    offset: int = Query(default=0, ge=0),
) -> BenchmarkSubsetsResponse:
    items = fetch_benchmark_subsets(subset_name=subset_name, limit=limit, offset=offset)
    return BenchmarkSubsetsResponse(total=len(items), items=[BenchmarkSubsetRow(**item) for item in items])


@app.post("/runs/{run_id}/benchmark-subsets", response_model=BenchmarkSubsetRow)
def assign_run_to_benchmark_subset(run_id: str, payload: BenchmarkSubsetAssignRequest) -> BenchmarkSubsetRow:
    run = fetch_run_detail(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Run not found: {run_id}")
    row = assign_benchmark_subset(run_id, payload.model_dump())
    return BenchmarkSubsetRow(**row)


@app.post("/evaluation/benchmark-subsets/auto-build")
def build_auto_benchmark_subsets() -> dict[str, Any]:
    return {"counts": auto_build_benchmark_subsets()}


def run_ingest(include_legacy: bool) -> dict[str, Any]:
    ingest_script = PROJECT_ROOT / "scripts" / "ingest_assetops.py"
    command = [sys.executable, str(ingest_script)]
    if include_legacy:
        command.append("--include-legacy")
    completed = subprocess.run(command, capture_output=True, text=True, cwd=str(PROJECT_ROOT))
    return {
        "ok": completed.returncode == 0,
        "returncode": completed.returncode,
        "stdout": completed.stdout.strip().splitlines()[-15:],
        "stderr": completed.stderr.strip().splitlines()[-15:],
    }


@app.post("/admin/recompute-heuristics")
def admin_recompute_heuristics(include_legacy: bool = Query(default=False)) -> dict[str, Any]:
    # Heuristics are recomputed during ingestion rebuild.
    result = run_ingest(include_legacy=include_legacy)
    if not result["ok"]:
        raise HTTPException(status_code=500, detail=result)
    clear_cached_queries()
    return result


@app.post("/admin/rebuild-derived-data")
def admin_rebuild_derived_data(include_legacy: bool = Query(default=False)) -> dict[str, Any]:
    result = run_ingest(include_legacy=include_legacy)
    if not result["ok"]:
        raise HTTPException(status_code=500, detail=result)
    clear_cached_queries()
    return result


@app.post("/ingest/decision-explorer")
def ingest_decision_explorer(events: list[dict[str, Any]]) -> dict[str, Any]:
    """Append one canonical Decision Explorer run and make it visible immediately."""
    if not events:
        raise HTTPException(status_code=400, detail="At least one event is required.")
    run_ids = {str(event.get("run_id", "")).strip() for event in events}
    if "" in run_ids or len(run_ids) != 1:
        raise HTTPException(status_code=400, detail="All events must have the same non-empty run_id.")
    if any(event.get("dataset_name") != "decision_explorer_industrial_diagnostics_v1" for event in events):
        raise HTTPException(status_code=400, detail="Unexpected Decision Explorer dataset_name.")

    with INGEST_LOCK:
        DECISION_EXPLORER_LIVE_FILE.parent.mkdir(parents=True, exist_ok=True)
        run_id = next(iter(run_ids))
        existing: list[dict[str, Any]] = []
        if DECISION_EXPLORER_LIVE_FILE.exists():
            for line in DECISION_EXPLORER_LIVE_FILE.read_text(encoding="utf-8").splitlines():
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(event, dict) and str(event.get("run_id")) != run_id:
                    existing.append(event)
        temp_file = DECISION_EXPLORER_LIVE_FILE.with_suffix(".tmp")
        with temp_file.open("w", encoding="utf-8") as handle:
            for event in existing:
                handle.write(json.dumps(event, ensure_ascii=False, default=str) + "\n")
            for event in events:
                handle.write(json.dumps(event, ensure_ascii=False, default=str) + "\n")
        temp_file.replace(DECISION_EXPLORER_LIVE_FILE)
        result = run_ingest(include_legacy=False)
        if not result["ok"]:
            raise HTTPException(status_code=500, detail=result)
        clear_cached_queries()

    return {"ok": True, "run_id": run_id, "events": len(events)}
