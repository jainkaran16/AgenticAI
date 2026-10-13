# Agent Viz new-functionality audit

Date: 2026-10-08

## Result

The Decision Explorer integration and the new review features work end to end against the current local dataset. Agent Viz contains 296 runs: 246 Decision Explorer runs and 50 previously ingested OpenClaw runs.

## Data verification

- All 246 Decision Explorer runs and all 3,672 exported events were ingested.
- Database step counts match the source traces for every Decision Explorer run.
- Execution status and answer assessment are separate. The Decision Explorer runs completed technically; 232 match the benchmark reference and 14 differ from it.
- The 50 OpenClaw runs have no Decision Explorer benchmark reference and are correctly shown as `not evaluated`.
- All six Decision Explorer agents appear in every Decision Explorer run. The diagnostic harness is shown separately as one orchestrator.
- Benchmark fields match the source dataset for all 246 runs, including case ID, category, source type, review request, retrieval hit@5, retrieval precision@5, and evidence grounding.
- Recorded evidence IDs resolve consistently across each run. The only unavailable records are derived `D-001` through `D-005` citations, because their generated record bodies were not included in the historical export.

## Functionality checked

### Run Explorer

- Source, run status, agent result, answer assessment, agent count, orchestrator count, step count, errors, and tool counts display correctly.
- The Answer Assessment filter works for matches, differences, and unevaluated runs.
- The Decision Explorer source filter is available.
- The Reference Differences shortcut returns exactly 14 runs and keeps them separate from technical failures.
- Refresh reloads data while preserving the active filters.
- Inspect and Compare links open the selected run.

### Run inspection

- The page distinguishes execution errors from benchmark differences.
- Step colors use technical step status; successful verification steps are not marked as errors.
- The current action and the next recorded step are shown separately.
- Agent contributions, evidence, final answer, benchmark reference, confidence, review request, and reasoning observations are visible.
- Missing coordinator reports and unavailable derived evidence records are stated explicitly instead of being presented as empty evidence.

### Compare

- Multiple runs load and align correctly.
- Produced answer, reference answer, and answer assessment are shown for each run.
- Confidence is formatted as a percentage, for example `30.6%` instead of `0.306`.

### Analytics

- Answer Assessments are separate from execution failures: 232 matches, 14 differences, and 50 not evaluated.
- Reasoning observations are shown separately from failure labels.
- Assessment and reasoning cards create working cohorts with representative runs.
- The unevaluated cohort correctly contains the 50 OpenClaw runs.

## Improvements made during this audit

- Added the answer-assessment filter to the API, frontend data client, URL state, Run Explorer, and analytics cohorts.
- Added Decision Explorer to the source filter.
- Added Reference Differences and Refresh Data controls.
- Added Answer Assessments and Reasoning Observations to fleet analytics.
- Corrected unevaluated-run counting across mixed datasets.
- Corrected comparison confidence formatting.
- Added automated coverage for assessment filtering and analytics counts.
- Added a collapsible Agent Reasoning Signals section with live counts and clickable cohorts for disagreement, evidence warnings, repeated verification, and human-review requests.
- Added a run-level reasoning panel that shows each agent's proposal by pass.

## Verification

- 14 pipeline tests pass.
- Python source compilation passes.
- The production web build and TypeScript checks pass.
- Git whitespace validation passes.
- Browser checks pass for Run Explorer, Reference Differences, Analytics cohorts, Compare, and run inspection.

## Data that is still unavailable

The current historical Decision Explorer export does not contain native runtime messages, native tool-call/result payloads, coordinator report bodies, generated `D-*` evidence bodies, or controlled paired runs that vary model parameters or personas. Agent Viz now describes these absences accurately. Collecting those fields in future Decision Explorer exports will enable deeper runtime and parameter-impact analysis.

## Agent-level problem audit

No Decision Explorer agent has a recorded technical execution failure in this export. All 3,672 events have successful status, no required agent is missing from any run, no agent step has an empty summary, and there are no recorded exceptions or failed tool calls.

There are still meaningful reasoning concerns:

- The three first-pass diagnosis agents disagree in 83 of 246 runs. This is normal multi-agent behavior, but it is a useful review signal rather than a technical failure.
- Ninety-six runs record an evidence-sufficiency warning. These warnings cover conflicting hypotheses or weak/missing evidence and correctly trigger another reasoning pass rather than ending the run as failed.
- Ninety-six runs repeat verification, 70 repeat the diagnostic-expert pass, and 41 repeat the pattern-agent pass. These are recovery/refinement loops recorded by the system, not crashes.
- Eleven of the 14 benchmark differences also contain first-pass agent disagreement.
- Twenty-one runs have a retrieval gap, meaning none of the top five retrieved records supports the benchmark label.
- Twenty-eight runs have only partial retrieval support.
- Fourteen ambiguous cases were not escalated for review.
- Two answers that differ from the reference were not escalated for review.
- Eighty-six runs requested review, including 12 of the 14 benchmark differences.

The strongest current concern is therefore evidence selection and disagreement resolution, not agents crashing. These conditions should be shown as `reasoning observations` or `review signals`; calling them failures would incorrectly mix answer quality with execution reliability.
