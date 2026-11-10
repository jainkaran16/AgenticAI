# Agent Viz UI redesign plan

Status: Stages 1–6 implemented locally and the comparison revised after review. Stage 7 engineering checks completed; the professor walkthrough remains to be done.

## Goal

Help someone understand an agent run in one screen: who acted, in what order, where a problem appeared, what evidence supported the decision, and how other runs differed. The main priority is the comparison experience and the visual representation of agent behavior. Keep the complete trace available by selecting an item. The overview should carry the story; the inspector should carry the exact text.

The primary desktop target is 1366 × 768 (also check 1440 × 900). The page itself should never scroll sideways. Long traces use an overview and a horizontally scrollable card track inside the page. All run tracks scroll together. A selected item's full text may scroll inside its run's detail panel. On narrow screens, that panel moves below its run's cards. A single view should expose the most useful relationships; it cannot show every word of every trace at a readable size.

## What is already here

- Runs page: searchable and filterable table, fleet snapshot, failure families, and suggested drill-downs.
- Run page: execution ribbon, step filters, answer assessment, reasoning signals, phase map, workflow checks, evidence bundle, review notes, and metadata.
- Compare page: multi-run setup, error-growth graph, agent activation cards with a fixed detail panel, and the previous step view as a toggle.
- Analytics page: outcome charts, failure timing, emergence matrix, complexity/error scatterplot, labels, tools, gaps, and cohort drill-down.
- Experiment page: controlled 50-trace summary, step-divergence chart, and representative runs.
- Case studies page: saved runs and benchmark subsets.

These views contain substantial information. Their main UI problem is that the same story is divided into several tall sections. A reviewer must move between charts, ribbons, labels, and raw steps to connect a signal with its cause. In Compare, separate horizontal tracks also make corresponding moments hard to align. The current agent cards are a useful first version, but small text and repeated abbreviations make their meaning hard to scan.

## Shared design rules

1. Show three layers consistently: **overview** (the shape of a run), **selection** (the detail panel beside the chosen run), and **raw evidence** (expand only when needed).
2. Use a stable visual language across pages: hue for step/activity type; an icon and border/pattern for success, warning, or error; a selected outline for focus. Never rely on color alone. Put a compact, visible legend beside the visualization.
3. Display a human label first, with the exact run ID, step ID, source, and provenance available in the inspector. Separate execution status, answer correctness, human-review request, and model-provided confidence; they answer different questions.
4. Use selection as the main interaction. A click on a chart point, agent block, failure marker, or table row should highlight the related moment everywhere on that page. Add keyboard movement, focus styles, and an accessible text equivalent for charts.
5. Preserve URL state for selected runs, filters, view mode, and selected item so a professor can reopen a specific explanation.
6. Make dense views purposeful: show the most useful signals first; use filters, tabs, and drawers for secondary material. Do not shrink text until it becomes unreadable.

## Proposed screen layouts

### 1. Compare Runs (primary focus)

Design one comparison canvas that includes **every selected run**, with no fixed run-count limit and no special two- or three-run focus mode. Two or three runs will be common, but selecting more should use the same interaction. Give each run a labeled row against a shared sequence of aligned moments. Keep the run summary and that run's detail panel on the same horizontal level while the card tracks scroll together. An internal vertical scroll is acceptable when more rows exist than fit on screen. The graph above the trace stack can jump to any run.

Keep **Agent mode** and **Step mode** as adjacent controls above the same comparison canvas. Switching between them takes one click, keeps all selected runs in the same order, and preserves the selected moment where a corresponding item exists. Agent mode leads with the agent name and groups consecutive steps into repeated agent visits. Step mode leads with the step number and shows the agent as secondary context. Both modes use aligned rows. Cards show a recorded result or diagnosis, evidence IDs, action, status, and available tool information. Agent cards also show a colored strip for the steps they contain. The legend explains activity colors; text and status symbols keep color from being the only signal.

Make the visualization interactive: selecting a position highlights its counterparts across **all selected runs** and updates a detail panel in each run's row. Those panels show full recorded text and expandable tool payloads. Offer **All / Differences / Errors**, **Go to first difference**, and **Go to next difference** controls. One differing aligned position counts once when any selected run changes a meaningful recorded field or lacks an activity. The reason appears in the axis and selected-position summary. A labeled position map helps navigation, and the original comparison graph sits above the trace stack on the same page.

The shared alignment model compares the whole selected set, including three or more runs. Step mode aligns by recorded step number; Agent mode aligns repeated agent visits in order. A difference may be a result, evidence, action, agent, activity type, tool input/output, status, retry field, step count, or missing activity. Timestamps and generated event IDs are excluded. Do not claim that the first visual difference caused the final answer. The compact error-growth graph and step-mix strips stay above the trace stack.

### 2. Single Run

Use a compact header for scenario, outcome, produced/reference answer, source, review request, and counts. The main canvas is an **agent visit map**: a horizontally scrollable sequence of readable cards. Repeated agent visits remain separate. Agent cards lead with the agent and grouped step range; Step cards lead with the step number. Both show action, key recorded result, evidence IDs, and status. A thin overview strip marks all positions. Selecting a card updates the detail panel beside the track, where complete text and tool payloads remain available. Existing deeper analysis, evidence, reviewer notes, report links, and metadata remain available below the visual workspace.

### 3. Run Explorer (home)

Make the top area a compact control bar with search, source, outcome, answer assessment, error-only, and a More filters drawer. Below it, show a small cohort summary and a single interactive run list. Each row should include a short scenario, source/provenance badge, outcome, answer assessment, agent count, step-count micro timeline, and first-error marker. Selecting a row opens a preview pane with answer, first issue, agent sequence, and actions to inspect or compare. Failure-family and fleet charts become a tab in this workspace, with chart-to-list filtering and a clear active-filter chip. This removes the repeated hero/KPI/chart/table hierarchy while keeping advanced filters available.

### 4. Fleet Analytics

Use one visible filter/context bar and a grid of small, linked charts. Clicking an outcome segment, scatterplot point, failure-timing cell, tool row, or gap label should select the same cohort and update a run preview/list in the same screen. Put denominators and cohort size beside every percentage. Keep outcome, answer assessment, and execution errors visually distinct. A compact details drawer holds the full tables and definitions.

### 5. Controlled Experiment

Make the controls explicit: fixed input, changed data mode, changed top-k, and number of runs. Use a linked three-part view: answer distribution, divergence-by-stage heat strip, and representative run rows. Selecting a stage updates a concise comparison of evidence/action/answer; selecting a data mode or top-k filters all three. Derive claim text from the loaded experiment response instead of presenting hard-coded conclusions. Label association as association, not proof of cause; explain that confidence is the recorded system score, not a calibrated probability.

### 6. Case Studies and shared navigation

Present saved cases and benchmark subsets as compact, searchable cards with a small evidence preview and one-click open/compare actions. Make the active navigation item obvious. Use consistent page titles, loading/empty/error states, short terminology, and a small help/legend popover. Keep reviewer actions visible only when relevant to the selected run.

## Delivery order (review and implement one stage at a time)

This is a quality-driven UI roadmap, not a plan capped by the earlier December 15 date. We can implement it in reviewable stages, improving the design after testing each one.

| Stage | Work | Reviewable result |
| --- | --- | --- |
| 1. Comparison design and visual language | Define the all-run canvas, compact rows, fixed inspector, legend, and Agent/Step switch; evaluate 2, 3, and larger selections | Every selected run has a place in the same design |
| 2. Shared alignment and dual modes | Align all selected runs to shared moments in both Agent and Step modes; preserve selection on a one-click switch | The same comparison works in either view for any selected run count |
| 3. Linked comparison interactions | Add difference/error navigation, all-run selection highlighting, compact error summary, scalable inspector, and efficient row rendering | Reviewers can compare corresponding moments across the full selection |
| 4. Single-run workspace | Reuse the activation map, overview strip, and inspector; link findings and raw steps | A run can be understood quickly before comparing it |
| 5. Explorer and analytics | Row preview, linked filters/charts, compact cohort context | Users find and validate interesting runs quickly |
| 6. Experiment and cases | Linked stage selection, dynamic findings, evidence previews | The controlled experiment and saved examples share the same interaction model |
| 7. Polish and evaluation | Test representative success/failure/long/sparse runs, many-run scaling, responsive and keyboard use, professor walkthrough | Verify that compactness preserves meaning and evidence |

Stages 1–3 provide the all-run comparison canvas, shared alignment, Agent/Step switch, and linked navigation. The revised comparison keeps the previous graph and places rich, scrollable cards in the trace stack; the old `/compare/legacy` address opens this same unified view. Stage 4 applies the same cards and scrolling to the single-run page. Stage 5 adds a quick-scan run explorer and an interactive analytics cohort overview. Stage 6 adds experiment filters and data-derived summaries, searchable case studies, and active navigation. Stage 7 checks build quality, representative browser flows, narrow-screen behavior, and keyboard focus. A professor walkthrough is still needed to evaluate comprehension with a new viewer.

## Review checks for every stage

- At 1366 × 768, the page shows the main question, visualization, and selected-item inspector without page-level horizontal scrolling; core comparison should not need page-level vertical travel to reach the selected details. A bounded canvas may scroll internally when many runs are selected.
- A reviewer can find the first issue, identify its agent and evidence, and compare it with another run in a few clicks. Record the click count and time on 3–5 representative tasks rather than claim improvement from appearance alone.
- Success/failure, answer correctness, review request, confidence, and real/controlled-synthetic source are displayed accurately and separately; unknown values are shown as unknown.
- Long traces, repeated agents, missing agent names, failed tool calls followed by successful retries, empty evidence, two/three selected runs, and larger selections have readable states. Every selected run remains represented in both modes.
- Switching Agent ↔ Step takes one click and retains run order and the closest corresponding selected moment.
- Keyboard focus, text labels, contrast, and narrow-screen navigation remain usable; all raw trace text is still accessible.

## Current default

Compare opens in Agent mode. Agent and Step modes remain available with one click and include every selected run. The chosen mode is saved in the comparison URL.
