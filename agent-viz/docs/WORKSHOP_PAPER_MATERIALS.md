## 1) Project Context

This project focuses on building a visual analytics system for agent trajectories, with the goal of making agent behavior easier for humans to inspect and debug.
The core question we addressed is: when an agent run fails, can we quickly see where it started failing, how the failure propagated, and what was missing in the execution path?

The work is scoped around:
- step-by-step trajectory navigation
- success vs failure comparison
- failure-category overlays
- gap/empty-space detection (missing tool use, missing verification, absent reasoning steps)
- fleet-level pattern analysis
- case-study style debugging summaries

The emphasis is on interpretability and post-hoc analysis, not model improvement.

## 2) What We Built

### 2.1 Data pipeline

- Ingestion script that parses trace files and writes normalized records.
- Normalized storage in DuckDB with run/step/annotation-level tables.
- Support for real session-style traces and compatibility with earlier simplified fixtures.
- Repeatable ingestion flow for rebuilding derived tables.

### 2.2 Backend

- FastAPI service over DuckDB.
- Endpoints for:
  - run listing and filtering
  - run metadata
  - ordered step timeline
  - run-to-run comparison
  - failure summaries
  - analytics slices (labels, tools, gaps)
  - report/case-study payloads

### 2.3 Frontend

- Next.js dashboard with coordinated views:
  - Run Explorer
  - Trace Viewer
  - Compare View
  - Analytics View
  - Case Study View

- Features implemented in UI:
  - filtering by outcome, search, step counts, labels, and source fields
  - timeline inspection with tool-call details and error highlights
  - quick jump to first error
  - failure overlay badges
  - gap signal panel
  - side-by-side comparison with alignment-aware mismatch callouts

## 3) Current Implementation Snapshot (Measured)

Metrics from the current database:

| Metric | Value |
|---|---:|
| Runs | 47 |
| Steps | 359 |
| Annotations | 51 |
| Success | 38 |
| Fail | 9 |
| Unknown | 0 |
| Success Rate | 80.9% |

Top tools observed:
- `web_fetch` (144)
- `read` (46)
- `exec` (24)
- `update_plan` (12)
- `edit` (8)
- `process` (2)

Top overlays / labels:
- `repeated_retry` (19)
- `partial_recovery` (10)
- `absent_reasoning_step` (9)
- `http_server_error` (4)
- `early_quit` (4)
- `upstream_http_error` (1)
- `tool_misuse` (1)
- `rate_limited` (1)
- `http_client_error` (1)
- `http_not_found` (1)

## 4) Requirement Coverage

| Capability | Status | Evidence |
|---|---|---|
| Step-by-step trajectory navigation | Implemented | `apps/web/app/runs/[run_id]/page.tsx` |
| Success vs failure comparison | Implemented | `apps/web/app/compare/page.tsx` |
| Failure-category highlighting | Implemented | `annotations` table + overlay rendering |
| Empty-space/gap detection | Implemented (rule-based) | gap labels + missing-step signals |
| Tool usage analysis | Implemented | analytics endpoints + charts |
| Error analysis support | Implemented | first-failure cues + failure summaries |
| Fleet-level analytics | Implemented | analytics view and APIs |
| Case-study/report workflow | Implemented | case studies page + exportable summary payloads |

## 5) Figures and Evidence Artifacts

### Figure 1: System architecture

![System Architecture](report_assets/figure_architecture_static.png)

### Figure 2: Main interface views

#### A. Run Explorer (cohort + failure families)

![Run Explorer](report_assets/home_run_explorer_retry.png)

#### B. Trace Viewer (single-run diagnosis)

![Trace Viewer](report_assets/run_detail_retry.png)

#### C. Compare View (stacked trajectories)

![Compare View](report_assets/compare_retry.png)


#### D. Fleet Analytics (cross-run patterns)

![Fleet Analytics](report_assets/analytics_retry.png)

### Figure 3: Quantitative result panel

![Quantitative Results](report_assets/figure_results_panels.png)

### Additional capture: Case-study workflow

![Case Studies](report_assets/case_studies_retry.png)

## 6) Main Features (Use + Benefit + Screenshot)

### 6.1 Run Explorer and Cohort Filtering

Use: explore runs with filters for outcome, query, tool, source, error presence, labels, and time range.
Benefit: reduces debugging time by narrowing large run sets to the exact failure cohort quickly.

![Run Explorer Feature](report_assets/home_run_explorer_retry.png)

### 6.2 Trace Viewer with Step-by-Step Diagnosis

Use: inspect one run with a timeline ribbon, step details, tool input/output, and jump-to-first-error.
Benefit: makes failure emergence visible at step level instead of reading raw logs line by line.

![Trace Viewer Feature](report_assets/run_detail_retry.png)

### 6.3 Failure Overlays and Gap Signals

Use: show labels such as retries, partial recovery, missing verification, and other gap indicators on the run.
Benefit: exposes hidden missing actions and likely failure patterns early in review.

![Failure and Gap Signals](report_assets/run_detail_retry.png)

### 6.4 Compare View (Multi-Run Trajectory Analysis)

Use: stack multiple traces, compare step mix, cumulative error growth, and shared failure evidence.
Benefit: helps explain why one run failed while another succeeded under similar conditions.

![Compare Feature](report_assets/compare_retry.png)

### 6.5 Fleet Analytics Dashboard

Use: aggregate view of outcome mix, failure timing, emergence matrix, scatter, labels, tools, and gaps.
Benefit: supports prioritization by prevalence and pattern density across many runs.

![Analytics Feature](report_assets/analytics_retry.png)

### 6.6 Case Study and Evidence Workflow

Use: curate saved runs, maintain benchmark subsets, and package reproducible evidence links.
Benefit: converts ad-hoc debugging into reusable artifacts for professor reviews and paper writing.

![Case Study Feature](report_assets/case_studies_retry.png)

### 6.7 Architecture and Result Summaries

Use: architecture and quantitative figures summarize end-to-end system design and measured outcomes.
Benefit: provides paper-ready visuals that connect implementation details with empirical results.

![Architecture Summary](report_assets/figure_architecture_static.png)
![Results Summary](report_assets/figure_results_panels.png)

## 7) Evaluation Plan

The planned evaluation setup is:
1. Build a controlled set of diagnostic tasks with known perturbations.
2. Compare two conditions:
   - baseline log-only inspection
   - dashboard-assisted inspection
3. Measure:
   - time to identify root cause
   - correctness of failure-chain reconstruction
   - completeness of identified contributing factors
4. Collect analyst feedback:
   - confidence in diagnosis
   - perceived clarity of reasoning trajectory

## 8) Challenges and Next Work

- Real trace availability and schema variation required building adapters and fallback parsing logic.
- Some broader observability elements (communication-centric and explicit belief-state graph views) are currently partial and can be expanded.
- External generalization still depends on bringing in additional benchmark trace sources.
- Improve explicit causal chain reconstruction in compare/debug workflows.
- Expand evaluation dataset size and curated benchmark subsets.
- Harden query performance and add precomputed summaries for larger-scale demos.
- Add richer review/annotation workflows for human evaluators.

---
This report reflects the current implementation and measured runtime artifacts in this repository.
