# Project 2 Pilot Integration

This pilot runs a small but representative set of Project 2 diagnostic cases and converts each complete agent execution into Project 1's canonical trace format.

## Coverage

- One case from every AFRB scenario in `test_scenarios.csv`
- All AFRB scenario categories
- Real and synthetic AFRB records
- One positive and one negative-polarity FailureSensorIQ case
- Full Project 2 audit timeline, evidence IDs, agent names, warnings, review decision, confidence, prediction, and ground truth result

## Run the exporter

From the Project 1 repository:

```bash
env -u OPENAI_API_KEY LLM_PROVIDER=openai python scripts/integrate_project2.py \
  --project2-backend /path/to/Advanced-Project-Fall2026/backend
```

The command creates:

- `data/project2_pilot/selected_cases.csv`
- `data/project2_pilot/full_responses.json`
- `data/project2_pilot/pilot_summary.json`
- `data/raw/project2_pilot/*.jsonl`

## Build one combined Project 1 database

```bash
python scripts/ingest_assetops.py \
  --raw-dir Dataset \
  --additional-raw-dir data/raw/project2_pilot \
  --db-path db/traces_integrated.duckdb \
  --normalized-out data/normalized/traces_integrated.jsonl
```

Run the Project 1 API against the combined database:

```bash
TRACE_DB_PATH=db/traces_integrated.duckdb uvicorn apps.api.app.main:app --host 127.0.0.1 --port 8001
```

Project 2 runs appear with source `industrial_diagnostic`. A diagnosis is marked successful only when it matches the case's ground truth. A human-review decision is not treated as proof of success.

The verified pilot results are recorded in `docs/project2_pilot_results.md`.
