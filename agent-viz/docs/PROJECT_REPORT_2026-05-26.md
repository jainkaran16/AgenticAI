# Project Implementation Report: Agent Viz

Date: 2026-05-26 (America/New_York)
Project: Visual Analytics for Agent Trajectories & Failure Modes
Repository Path: `/Users/raksh/Documents/New project/agent-viz`

## 1. Executive Summary

This report documents the **actual current implementation state** of Agent Viz using real project artifacts:
- real OpenClaw traces from `Dataset/`
- fresh ingestion run output
- DuckDB metrics queried directly from `db/traces.duckdb`
- unit test execution output
- runtime page captures and UI/error captures from local execution

Current dataset-level result snapshot:
- Runs: **47**
- Steps: **359**
- Annotations: **51**
- Success/Fail split: **success=38, fail=9**

## 2. Scope and Evidence Sources

Primary evidence files generated during this report run:
- `docs/report_assets/ingestion_run.txt`
- `docs/report_assets/test_run.txt`
- `docs/report_assets/report_data.json`
- `docs/report_assets/chart_outcomes.png`
- `docs/report_assets/chart_top_tools.png`
- `docs/report_assets/chart_top_labels.png`
- `docs/report_assets/chart_step_types.png`
- `docs/report_assets/snapshot_ingestion_output.png`
- `docs/report_assets/snapshot_test_output.png`
- `docs/report_assets/home_run_explorer_retry.png`
- `docs/report_assets/run_detail_retry.png`
- `docs/report_assets/compare_retry.png`
- `docs/report_assets/analytics_retry.png`
- `docs/report_assets/case_studies_retry.png`

## 3. Architecture (Implemented)

```mermaid
flowchart LR
    A["Raw OpenClaw Session JSONL\nDataset/openclaw_session_trace_*.jsonl"] --> B["Ingestion Script\nscripts/ingest_assetops.py"]
    B --> C["Normalized JSONL\ndata/normalized/traces.jsonl"]
    B --> D["DuckDB\ndb/traces.duckdb"]
    D --> E["FastAPI\napps/api/app/main.py"]
    E --> F["Next.js UI\napps/web/app/*"]
    D --> G["Analytics/Heuristics\nlabels + gap signals"]
    G --> E
```

```mermaid
sequenceDiagram
    participant U as User
    participant W as Next.js Web
    participant API as FastAPI
    participant DB as DuckDB

    U->>W: Open run explorer / run detail / compare
    W->>API: GET /runs, /runs/{run_id}/steps, /compare
    API->>DB: SQL queries (runs, steps, annotations, analytics)
    DB-->>API: Result rows
    API-->>W: JSON payload
    W-->>U: Tables, timelines, overlays, analytics charts
```

## 4. Data and Results (Real)

### 4.1 Outcome Distribution

| Outcome | Count |
|---|---:|
| success | 38 |
| fail | 9 |

![Outcome Chart](report_assets/chart_outcomes.png)

### 4.2 Top Tools

| Tool | Count |
|---|---:|
| web_fetch | 144 |
| read | 46 |
| exec | 24 |
| update_plan | 12 |
| edit | 8 |
| process | 2 |

![Top Tools Chart](report_assets/chart_top_tools.png)

### 4.3 Top Labels / Failure Overlays

| Label | Count |
|---|---:|
| repeated_retry | 19 |
| partial_recovery | 10 |
| absent_reasoning_step | 9 |
| http_server_error | 4 |
| early_quit | 4 |
| upstream_http_error | 1 |
| tool_misuse | 1 |
| rate_limited | 1 |
| http_client_error | 1 |
| http_not_found | 1 |

![Top Labels Chart](report_assets/chart_top_labels.png)

### 4.4 Step Type Distribution

![Step Type Chart](report_assets/chart_step_types.png)

### 4.5 Sample Recent Runs

| Run ID | Outcome | Steps | Failure Category | Started At |
|---|---|---:|---|---|
| `run_openclaw_ef4f56aa66f2` | success | 2 | (none) | 2026-04-30 23:08:02.222000 |
| `run_openclaw_d74552bfc0d0` | fail | 12 | http_server_error | 2026-04-30 23:07:17.517000 |
| `run_openclaw_18e7db5b0a19` | fail | 13 | upstream_http_error | 2026-04-30 23:07:00.824000 |
| `run_openclaw_75c645558d25` | fail | 19 | http_server_error | 2026-04-30 23:06:12.140000 |
| `run_openclaw_86e55e8563c7` | success | 6 | (none) | 2026-04-30 23:05:03.912000 |

## 5. Runtime Execution Evidence

### 5.1 Ingestion Script (Fresh Run)

![Ingestion Output Snapshot](report_assets/snapshot_ingestion_output.png)

Raw log: `docs/report_assets/ingestion_run.txt`

### 5.2 Test Execution (Fresh Run)

![Test Output Snapshot](report_assets/snapshot_test_output.png)

Raw log: `docs/report_assets/test_run.txt`

## 6. UI / Runtime Capture

The following captures were taken from local runtime behavior during this report pass.

### 6.1 Run Explorer (Home)

![Run Explorer Runtime Capture](report_assets/home_run_explorer_retry.png)

### 6.2 Run Detail (Trace Viewer)

![Run Detail Runtime Capture](report_assets/run_detail_retry.png)

### 6.3 Compare View

![Compare Runtime Capture](report_assets/compare_retry.png)

### 6.4 Analytics View

![Analytics Runtime Capture](report_assets/analytics_retry.png)

### 6.5 Case Studies View

![Case Studies Runtime Capture](report_assets/case_studies_retry.png)

Note: these screenshots were recaptured in a clean run after restarting API/web servers on fresh ports.

## 7. Interpretation

What is working and evidenced:
- Ingestion pipeline runs successfully over real OpenClaw data.
- DuckDB contains non-trivial real dataset (47 runs, 359 steps).
- Heuristic overlays are present and distributed across multiple categories.
- Unit tests currently pass (`Ran 4 tests ... OK`).

Operational note:
- Previous transient dev-server rendering issues were addressed for this capture pass by fresh server restarts and immediate route capture.

## 8. Repro Steps Used for This Report

```bash
cd "/Users/raksh/Documents/New project/agent-viz"
python scripts/ingest_assetops.py
python -m unittest tests/test_week9_pipeline.py
python - <<'PY2'
import duckdb
con=duckdb.connect('db/traces.duckdb', read_only=True)
print(con.execute('select count(*) from runs').fetchone())
print(con.execute('select count(*) from steps').fetchone())
PY2
```

---
Generated from live project artifacts on 2026-05-26.
