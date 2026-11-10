"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { clampPercent, clusterRunsByFingerprint } from "../lib/analysis";
import { fetchAllRuns, fetchRuns } from "../lib/api";
import type { RunRow } from "../lib/types";

const columnHelper = createColumnHelper<RunRow>();
const PAGE_SIZE = 20;

function parseOptionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function copyText(value: string) {
  if (typeof window === "undefined") return;
  void navigator.clipboard.writeText(value);
}

export default function HomePage() {
  const [outcome, setOutcome] = useState("all");
  const [q, setQ] = useState("");
  const [tool, setTool] = useState("");
  const [source, setSource] = useState("all");
  const [answerAssessment, setAnswerAssessment] = useState("all");
  const [agentSignal, setAgentSignal] = useState("all");
  const [stepType, setStepType] = useState("all");
  const [hasErrors, setHasErrors] = useState("all");
  const [label, setLabel] = useState("");
  const [startedAfter, setStartedAfter] = useState("");
  const [startedBefore, setStartedBefore] = useState("");
  const [sortBy, setSortBy] = useState("run_id");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [minSteps, setMinSteps] = useState("");
  const [maxSteps, setMaxSteps] = useState("");
  const [minErrorSteps, setMinErrorSteps] = useState("");
  const [maxErrorSteps, setMaxErrorSteps] = useState("");
  const [shareNotice, setShareNotice] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [filtersInitialized, setFiltersInitialized] = useState(false);

  const [rows, setRows] = useState<RunRow[]>([]);
  const [summaryRows, setSummaryRows] = useState<RunRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewRunId, setPreviewRunId] = useState<string | null>(null);

  const columns = useMemo(
    () => [
      columnHelper.accessor("run_id", {
        header: "Run ID",
        cell: (info) => info.getValue().slice(0, 14),
      }),
      columnHelper.accessor((row) => row.scenario ?? row.task_id ?? "-", {
        id: "task_or_scenario",
        header: "Task/Scenario",
      }),
      columnHelper.accessor("outcome", {
        header: "Run Status",
      }),
      columnHelper.accessor("source", {
        header: "Source",
        cell: (info) => info.getValue() ?? "-",
      }),
      columnHelper.accessor((row) => row.task_id ?? "-", {
        id: "agent_result",
        header: "Agent Result",
      }),
      columnHelper.accessor((row) => row.answer_assessment?.replaceAll("_", " ") ?? "not evaluated", {
        id: "answer_assessment",
        header: "Answer Assessment",
      }),
      columnHelper.accessor((row) => row.outcome === "fail" ? row.failure_category ?? "unclassified_agent_failure" : "-", {
        id: "failure_family",
        header: "Failure Family",
      }),
      columnHelper.accessor("distinct_agents", {
        header: "Agents",
      }),
      columnHelper.accessor("distinct_orchestrators", {
        header: "Orchestrators",
      }),
      columnHelper.accessor("num_steps", {
        header: "Steps",
      }),
      columnHelper.accessor("error_steps", {
        header: "Errors",
      }),
      columnHelper.accessor("tool_call_steps", {
        header: "Tool Calls",
      }),
      columnHelper.accessor("distinct_tools", {
        header: "Distinct Tools",
      }),
      columnHelper.display({
        id: "actions",
        header: "Actions",
        cell: (info) => {
          const runId = info.row.original.run_id;
          return (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <Link href={`/runs/${encodeURIComponent(runId)}`} className="kpi-chip">
                Inspect
              </Link>
              <Link href={`/compare?left_run_id=${encodeURIComponent(runId)}&mode=aligned`} className="kpi-chip">
                Compare
              </Link>
            </div>
          );
        },
      }),
    ],
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    setOutcome(params.get("outcome") ?? "all");
    setQ(params.get("q") ?? "");
    setTool(params.get("tool") ?? "");
    setSource(params.get("source") ?? "all");
    setAnswerAssessment(params.get("answer_assessment") ?? "all");
    setAgentSignal(params.get("agent_signal") ?? "all");
    setStepType(params.get("step_type") ?? "all");
    setHasErrors(params.get("has_errors") ?? "all");
    setLabel(params.get("label") ?? "");
    setStartedAfter(params.get("started_after") ?? "");
    setStartedBefore(params.get("started_before") ?? "");
    setSortBy(params.get("sort_by") ?? "run_id");
    setSortDir((params.get("sort_dir") as "asc" | "desc") ?? "asc");
    setMinSteps(params.get("min_steps") ?? "");
    setMaxSteps(params.get("max_steps") ?? "");
    setMinErrorSteps(params.get("min_error_steps") ?? "");
    setMaxErrorSteps(params.get("max_error_steps") ?? "");
    const pageParam = Number(params.get("page") ?? "1");
    setPageIndex(Number.isFinite(pageParam) && pageParam > 0 ? pageParam - 1 : 0);
    setFiltersInitialized(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !filtersInitialized) return;
    const params = new URLSearchParams();
    const entries: Record<string, string> = {
      outcome,
      q,
      tool,
      source,
      answer_assessment: answerAssessment,
      agent_signal: agentSignal,
      step_type: stepType,
      has_errors: hasErrors,
      label,
      started_after: startedAfter,
      started_before: startedBefore,
      sort_by: sortBy,
      sort_dir: sortDir,
      min_steps: minSteps,
      max_steps: maxSteps,
      min_error_steps: minErrorSteps,
      max_error_steps: maxErrorSteps,
      page: pageIndex > 0 ? String(pageIndex + 1) : "",
    };
    for (const [key, value] of Object.entries(entries)) {
      if (!value || value === "all") continue;
      params.set(key, value);
    }
    const nextUrl = params.toString() ? `/?${params.toString()}` : "/";
    window.history.replaceState(null, "", nextUrl);
  }, [
    pageIndex,
    hasErrors,
    label,
    maxErrorSteps,
    maxSteps,
    minErrorSteps,
    minSteps,
    outcome,
    q,
    sortBy,
    sortDir,
    source,
    answerAssessment,
    agentSignal,
    startedAfter,
    startedBefore,
    stepType,
    tool,
    filtersInitialized,
  ]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);

    fetchRuns({
      outcome,
      q,
      tool,
      source,
      answer_assessment: answerAssessment,
      agent_signal: agentSignal,
      step_type: stepType,
      has_errors: hasErrors,
      label,
      started_after: startedAfter || undefined,
      started_before: startedBefore || undefined,
      sort_by: sortBy,
      sort_dir: sortDir,
      min_steps: parseOptionalNumber(minSteps),
      max_steps: parseOptionalNumber(maxSteps),
      min_error_steps: parseOptionalNumber(minErrorSteps),
      max_error_steps: parseOptionalNumber(maxErrorSteps),
      limit: PAGE_SIZE,
      offset: pageIndex * PAGE_SIZE,
    })
      .then((data) => {
        if (!mounted) return;
        setRows(data.items);
        setTotal(data.total);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : "Unknown error");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [
    hasErrors,
    label,
    maxErrorSteps,
    maxSteps,
    minErrorSteps,
    minSteps,
    outcome,
    pageIndex,
    q,
    source,
    answerAssessment,
    agentSignal,
    sortBy,
    sortDir,
    startedAfter,
    startedBefore,
    stepType,
    tool,
    refreshKey,
  ]);

  useEffect(() => {
    let mounted = true;
    fetchAllRuns({
      outcome,
      q,
      tool,
      source,
      answer_assessment: answerAssessment,
      agent_signal: agentSignal,
      step_type: stepType,
      has_errors: hasErrors,
      label,
      started_after: startedAfter || undefined,
      started_before: startedBefore || undefined,
      sort_by: sortBy,
      sort_dir: sortDir,
      min_steps: parseOptionalNumber(minSteps),
      max_steps: parseOptionalNumber(maxSteps),
      min_error_steps: parseOptionalNumber(minErrorSteps),
      max_error_steps: parseOptionalNumber(maxErrorSteps),
    })
      .then((data) => {
        if (!mounted) return;
        setSummaryRows(data.items);
      })
      .catch(() => {
        if (!mounted) return;
        setSummaryRows([]);
      });
    return () => {
      mounted = false;
    };
  }, [
    hasErrors,
    label,
    maxErrorSteps,
    maxSteps,
    minErrorSteps,
    minSteps,
    outcome,
    q,
    source,
    answerAssessment,
    agentSignal,
    sortBy,
    sortDir,
    startedAfter,
    startedBefore,
    stepType,
    tool,
    refreshKey,
  ]);

  useEffect(() => {
    if (!loading && pageIndex > 0 && rows.length === 0) {
      setPageIndex((current) => Math.max(0, current - 1));
    }
  }, [loading, pageIndex, rows.length]);

  const table = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const summarySourceRows = summaryRows.length ? summaryRows : rows;

  const runSummary = useMemo(() => {
    let success = 0;
    let fail = 0;
    let unknown = 0;
    for (const row of summarySourceRows) {
      if (row.outcome === "success") success += 1;
      else if (row.outcome === "fail") fail += 1;
      else unknown += 1;
    }
    return { success, fail, unknown };
  }, [summarySourceRows]);

  const allFailureFamilies = useMemo(() => clusterRunsByFingerprint(summarySourceRows), [summarySourceRows]);
  const failureFamilies = allFailureFamilies;

  const trajectoryMoments = useMemo(() => {
    const maxStepsValue = Math.max(...summarySourceRows.map((row) => row.num_steps), 1);
    return summarySourceRows
      .slice()
      .sort((left, right) => {
        const leftMoment = left.first_error_step ?? left.num_steps + 5;
        const rightMoment = right.first_error_step ?? right.num_steps + 5;
        return leftMoment - rightMoment;
      })
      .slice(0, 5)
      .map((row) => ({
        ...row,
        moment: row.first_error_step ?? row.num_steps,
        barWidth: clampPercent(row.num_steps, maxStepsValue),
      }));
  }, [summarySourceRows]);

  const drilldownLinks = useMemo(
    () => [
      { label: "Reference differences", outcome: "all", hasErrors: "all", failureLabel: "", answerAssessment: "reference_differs" },
      { label: "All failures with errors", outcome: "fail", hasErrors: "true", failureLabel: "", answerAssessment: "all" },
      { label: "HTTP server errors", outcome: "fail", hasErrors: "all", failureLabel: "http_server_error", answerAssessment: "all" },
      { label: "Tool input errors", outcome: "fail", hasErrors: "all", failureLabel: "tool_input_error", answerAssessment: "all" },
      { label: "Rate-limited runs", outcome: "fail", hasErrors: "all", failureLabel: "rate_limited", answerAssessment: "all" },
    ],
    [],
  );

  const clearFilters = () => {
    setOutcome("all");
    setQ("");
    setTool("");
    setSource("all");
    setAnswerAssessment("all");
    setStepType("all");
    setHasErrors("all");
    setLabel("");
    setStartedAfter("");
    setStartedBefore("");
    setSortBy("run_id");
    setSortDir("asc");
    setMinSteps("");
    setMaxSteps("");
    setMinErrorSteps("");
    setMaxErrorSteps("");
    setPageIndex(0);
  };

  const applyDrilldown = (item: (typeof drilldownLinks)[number]) => {
    clearFilters();
    setOutcome(item.outcome);
    setHasErrors(item.hasErrors);
    setLabel(item.failureLabel);
    setAnswerAssessment(item.answerAssessment);
  };

  const outcomeChart = useMemo(() => {
    const totalCount = Math.max(summarySourceRows.length, 1);
    return [
      { label: "success", value: runSummary.success, tone: "#16a34a", width: clampPercent(runSummary.success, totalCount) },
      { label: "fail", value: runSummary.fail, tone: "#dc2626", width: clampPercent(runSummary.fail, totalCount) },
      { label: "unknown", value: runSummary.unknown, tone: "#64748b", width: clampPercent(runSummary.unknown, totalCount) },
    ];
  }, [summarySourceRows.length, runSummary.fail, runSummary.success, runSummary.unknown]);

  const shareCurrentView = () => {
    if (typeof window === "undefined") return;
    copyText(window.location.href);
    setShareNotice("Copied a shareable filtered run-explorer URL.");
    window.setTimeout(() => setShareNotice(""), 1800);
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstVisibleRun = total === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const lastVisibleRun = Math.min(total, pageIndex * PAGE_SIZE + rows.length);
  const previewRun = rows.find((run) => run.run_id === previewRunId) ?? rows[0] ?? null;

  return (
    <main className="container home-visual-page">
      <section className="hero-panel">
        <div>
          <p className="eyebrow">Project 1</p>
          <h1 className="hero-title">Visual Analytics for Agent Trajectories & Failure Modes</h1>
          <p className="hero-copy">Explore trajectories as cohorts, with failure families and first-error timing visible up front.</p>
          <div className="hero-stat-grid" style={{ marginTop: 18 }}>
            <div className="hero-stat-card">
              <span className="hero-stat-label">Matching runs</span>
              <strong className="hero-stat-value">{total}</strong>
            </div>
            <div className="hero-stat-card">
              <span className="hero-stat-label">Failure families</span>
              <strong className="hero-stat-value">{allFailureFamilies.length}</strong>
            </div>
            <div className="hero-stat-card">
              <span className="hero-stat-label">Earliest first error</span>
              <strong className="hero-stat-value">{trajectoryMoments[0]?.first_error_step ?? "none"}</strong>
            </div>
          </div>
        </div>
        <div className="hero-actions">
          <button onClick={() => setRefreshKey((value) => value + 1)}>Refresh data</button>
          <button className="btn-primary" onClick={shareCurrentView}>Share current view</button>
          <Link href="/analytics" className="kpi-chip">Open fleet analytics</Link>
          <Link href="/case-studies" className="kpi-chip">Open evidence bundles</Link>
        </div>
      </section>

      {shareNotice ? <p className="subtle" style={{ color: "#166534" }}>{shareNotice}</p> : null}

      <div className="kpi-row">
        <span className="kpi-chip">showing: <strong>{firstVisibleRun}-{lastVisibleRun}</strong> / matches: <strong>{total}</strong></span>
        <span className="kpi-chip">cohort success: <strong>{runSummary.success}</strong></span>
        <span className="kpi-chip">cohort fail: <strong>{runSummary.fail}</strong></span>
        <span className="kpi-chip">cohort unknown: <strong>{runSummary.unknown}</strong></span>
      </div>

      <section className="explorer-workspace panel" aria-label="Interactive run explorer">
        <div className="section-caption"><div><span className="section-kicker">Quick scan</span><h2 className="section-title">Find a run worth inspecting</h2></div><span className="subtle">Select a row to preview its outcome and first issue.</span></div>
        <div className="explorer-quick-filters"><input aria-label="Search runs" value={q} onChange={(event) => { setQ(event.target.value); setPageIndex(0); }} placeholder="Search scenario or run ID" /><select aria-label="Filter outcome" value={outcome} onChange={(event) => { setOutcome(event.target.value); setPageIndex(0); }}><option value="all">All outcomes</option><option value="success">Successful</option><option value="fail">Failed</option><option value="unknown">Unknown</option></select><select aria-label="Filter source" value={source} onChange={(event) => { setSource(event.target.value); setPageIndex(0); }}><option value="all">All sources</option><option value="decision_explorer">Decision Explorer</option><option value="openclaw_real">OpenClaw real</option><option value="canonical_synthetic">Synthetic</option><option value="industrial_diagnostic">Industrial diagnostic</option></select></div>
        <div className="explorer-quick-layout"><div className="explorer-quick-list">{rows.slice(0, 8).map((run) => <button key={run.run_id} className={`explorer-quick-row explorer-outcome-${run.outcome}`} aria-pressed={previewRun?.run_id === run.run_id} onClick={() => setPreviewRunId(run.run_id)}><span className="explorer-quick-title"><strong>{run.scenario ?? run.task_id ?? run.run_id}</strong><em>{run.outcome === "fail" ? "× Failed" : run.outcome === "success" ? "✓ Completed" : "? Unknown"}</em></span><span className="explorer-quick-meta">{run.source?.replaceAll("_", " ") ?? "source unknown"} · {run.distinct_agents} agents · {run.num_steps} steps · {run.error_steps} errors</span><span className="explorer-quick-progress"><i style={{ width: `${run.first_error_step === null ? 100 : Math.min(100, 100 * run.first_error_step / Math.max(run.num_steps, 1))}%` }} /></span></button>)}{!loading && rows.length === 0 ? <p className="subtle">No runs match these filters.</p> : null}<div className="explorer-quick-pagination"><button disabled={pageIndex === 0 || loading} onClick={() => setPageIndex((current) => Math.max(0, current - 1))}>Previous</button><span>Page {pageIndex + 1} of {totalPages}</span><button disabled={pageIndex + 1 >= totalPages || loading} onClick={() => setPageIndex((current) => current + 1)}>Next</button></div></div><aside className="explorer-quick-preview">{previewRun ? <><span className="section-kicker">Selected run</span><h3>{previewRun.scenario ?? previewRun.task_id ?? previewRun.run_id}</h3><div className="explorer-preview-facts"><span>Execution: <strong>{previewRun.outcome}</strong></span><span>Answer: <strong>{previewRun.answer_assessment?.replaceAll("_", " ") ?? "not evaluated"}</strong></span><span>First error: <strong>{previewRun.first_error_step ?? "none recorded"}</strong></span><span>Source: <strong>{previewRun.source?.replaceAll("_", " ") ?? "unknown"}</strong></span></div><div className="explorer-preview-actions"><Link href={`/runs/${encodeURIComponent(previewRun.run_id)}`}>Inspect run</Link><Link href={`/compare?run_ids=${encodeURIComponent(previewRun.run_id)}`}>Compare run</Link></div><small>{previewRun.run_id}</small></> : <p>Select a run to preview it.</p>}</aside></div>
      </section>

      <details className="run-deep-dive explorer-deep-dive"><summary>Open fleet charts, advanced filters, and the full runs table</summary>

      <div className="dashboard-feature-grid" style={{ marginBottom: 16 }}>
        <details className="panel" style={{ padding: 16 }}>
          <summary style={{ cursor: "pointer" }}>
            <span className="section-kicker">Cluster View</span>
            <span className="section-title" style={{ display: "block", marginTop: 4 }}>
              Failure Families ({allFailureFamilies.length})
            </span>
            <span className="subtle">Open to inspect agent failure mechanisms</span>
          </summary>
          <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
            {failureFamilies.map((family) => (
              <Link key={family.key} href={`/runs/${encodeURIComponent(family.sampleRunId)}`} className="family-card family-card-featured">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>{family.failureCategory}</strong>
                  <span className="pill" style={{ background: family.outcome === "fail" ? "#fee2e2" : "#dcfce7" }}>
                    {family.outcome}
                  </span>
                </div>
                <div className="subtle">runs: {family.count} | avg steps: {family.avgSteps}</div>
                <div className="subtle">sample run: {family.sampleRunId.slice(0, 18)}</div>
                <div className="micro-bar-track" style={{ marginTop: 8 }}>
                  <div className="micro-bar-fill" style={{ width: `${clampPercent(family.count, Math.max(failureFamilies[0]?.count ?? 1, 1))}%` }} />
                </div>
              </Link>
            ))}
          </div>
        </details>

        <section className="panel" style={{ padding: 16 }}>
          <div className="section-caption">
            <div>
              <span className="section-kicker">Distribution View</span>
              <h2 className="section-title">Fleet Snapshot</h2>
            </div>
            <span className="subtle">Micro-graphs from all matching runs</span>
          </div>
          <div style={{ display: "grid", gap: 12, marginBottom: 12 }}>
            {outcomeChart.map((item) => (
              <div key={item.label} className="mini-chart-card">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>{item.label}</strong>
                  <span className="subtle">{item.value}</span>
                </div>
                <div className="micro-bar-track">
                  <div className="micro-bar-fill" style={{ width: `${item.width}%`, background: item.tone }} />
                </div>
              </div>
            ))}
          </div>
          <h3 style={{ marginTop: 0, marginBottom: 8, fontSize: 16 }}>Failure Emergence Snapshot</h3>
          <p className="subtle">Where failure first shows up relative to trajectory length.</p>
          <div style={{ display: "grid", gap: 10 }}>
            {trajectoryMoments.map((row) => (
              <Link key={row.run_id} href={`/runs/${encodeURIComponent(row.run_id)}`} className="trajectory-row trajectory-row-featured">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>{row.run_id.slice(0, 16)}</strong>
                  <span className="subtle">
                    first issue: {row.first_error_step ?? "none"} / {row.num_steps}
                  </span>
                </div>
                <div className="timeline-strip">
                  <div className="timeline-fill" style={{ width: `${row.barWidth}%` }} />
                  {row.first_error_step !== null ? (
                    <div
                      className="timeline-marker"
                      style={{ left: `${clampPercent(row.first_error_step, row.num_steps)}%` }}
                    />
                  ) : null}
                </div>
                <div className="subtle">{row.failure_category ?? row.run_type ?? "untyped"}</div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <section className="panel" style={{ padding: 16, marginBottom: 16 }}>
        <div className="section-caption">
          <div>
            <span className="section-kicker">Analysis Workspace</span>
            <h2 className="section-title">Run Explorer</h2>
          </div>
          <span className="subtle">Inspect a run or open it directly in Compare from the table.</span>
        </div>
        <details className="compact-details">
          <summary>
            <span>Filters</span>
            <span className="subtle">{loading ? "Loading runs..." : `${rows.length} visible runs`}</span>
          </summary>
          <div className="filter-grid">
            <label>
              Outcome
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)} style={{ width: "100%" }}>
                <option value="all">all</option>
                <option value="success">success</option>
                <option value="fail">fail</option>
                <option value="unknown">unknown</option>
              </select>
            </label>
            <label>
              Search
              <input value={q} onChange={(e) => { setQ(e.target.value); setPageIndex(0); }} placeholder="run_id / task / scenario" style={{ width: "100%" }} />
            </label>
            <label>
              Tool
              <input value={tool} onChange={(e) => { setTool(e.target.value); setPageIndex(0); }} placeholder="tool name" style={{ width: "100%" }} />
            </label>
            <label>
              Source
              <select value={source} onChange={(e) => setSource(e.target.value)} style={{ width: "100%" }}>
                <option value="all">all</option>
                <option value="decision_explorer">decision_explorer</option>
                <option value="openclaw_real">openclaw_real</option>
                <option value="canonical_synthetic">canonical_synthetic</option>
                <option value="legacy">legacy</option>
              </select>
            </label>
            <label>
              Answer assessment
              <select value={answerAssessment} onChange={(e) => { setAnswerAssessment(e.target.value); setPageIndex(0); }} style={{ width: "100%" }}>
                <option value="all">all</option>
                <option value="matches_reference">matches reference</option>
                <option value="reference_differs">reference differs</option>
                <option value="not_evaluated">not evaluated</option>
              </select>
            </label>
            <label>
              Agent reasoning signal
              <select value={agentSignal} onChange={(e) => { setAgentSignal(e.target.value); setPageIndex(0); }} style={{ width: "100%" }}>
                <option value="all">all</option>
                <option value="agent_disagreement">agent disagreement</option>
                <option value="evidence_warning">evidence warning</option>
                <option value="repeated_verification">repeated verification</option>
                <option value="human_review_requested">human review requested</option>
              </select>
            </label>
            <label>
              Contains step type
              <select value={stepType} onChange={(e) => setStepType(e.target.value)} style={{ width: "100%" }}>
                <option value="all">all</option>
                <option value="thought">thought</option>
                <option value="action">action</option>
                <option value="observation">observation</option>
                <option value="tool_call">tool_call</option>
                <option value="planning">planning</option>
                <option value="research">research</option>
                <option value="verification">verification</option>
                <option value="recovery">recovery</option>
                <option value="final">final</option>
                <option value="unknown">unknown</option>
              </select>
            </label>
            <label>
              Has errors
              <select value={hasErrors} onChange={(e) => setHasErrors(e.target.value)} style={{ width: "100%" }}>
                <option value="all">all</option>
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            </label>
            <label>
              Label contains
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="annotation label" style={{ width: "100%" }} />
            </label>
            <label>
              Min steps
              <input type="number" min={0} value={minSteps} onChange={(e) => setMinSteps(e.target.value)} style={{ width: "100%" }} />
            </label>
            <label>
              Max steps
              <input type="number" min={0} value={maxSteps} onChange={(e) => setMaxSteps(e.target.value)} style={{ width: "100%" }} />
            </label>
            <label>
              Min error steps
              <input type="number" min={0} value={minErrorSteps} onChange={(e) => setMinErrorSteps(e.target.value)} style={{ width: "100%" }} />
            </label>
            <label>
              Max error steps
              <input type="number" min={0} value={maxErrorSteps} onChange={(e) => setMaxErrorSteps(e.target.value)} style={{ width: "100%" }} />
            </label>
            <label>
              Started after
              <input type="datetime-local" value={startedAfter} onChange={(e) => setStartedAfter(e.target.value)} style={{ width: "100%" }} />
            </label>
            <label>
              Started before
              <input type="datetime-local" value={startedBefore} onChange={(e) => setStartedBefore(e.target.value)} style={{ width: "100%" }} />
            </label>
            <label>
              Sort by
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ width: "100%" }}>
                <option value="started_at">started_at</option>
                <option value="num_steps">num_steps</option>
                <option value="error_steps">error_steps</option>
                <option value="tool_call_steps">tool_call_steps</option>
                <option value="run_id">run_id</option>
                <option value="outcome">outcome</option>
              </select>
            </label>
            <label>
              Sort direction
              <select value={sortDir} onChange={(e) => setSortDir(e.target.value as "asc" | "desc")} style={{ width: "100%" }}>
                <option value="desc">desc</option>
                <option value="asc">asc</option>
              </select>
            </label>
          </div>
          <div className="header-actions" style={{ marginTop: 12 }}>
            <button onClick={clearFilters}>Clear filters</button>
            <button onClick={shareCurrentView}>Copy share link</button>
            {error ? <span style={{ color: "#b91c1c" }}>{error}</span> : null}
          </div>
        </details>
      </section>

      <section className="panel" style={{ padding: 16, marginBottom: 16 }}>
        <div className="section-caption">
          <div>
            <span className="section-kicker">Shortcuts</span>
            <h2 className="section-title">Suggested Drill-Downs</h2>
          </div>
          <span className="subtle">Jump into common cohorts without rebuilding filters</span>
        </div>
        <div className="kpi-row" style={{ marginBottom: 0 }}>
          {drilldownLinks.map((item) => (
            <button
              type="button"
              key={item.label}
              className="kpi-chip"
              onClick={() => applyDrilldown(item)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      <section className="panel" style={{ padding: 12 }}>
        <div className="section-caption" style={{ padding: "4px 8px 8px" }}>
          <div>
            <span className="section-kicker">Evidence Table</span>
            <h2 className="section-title">Runs</h2>
          </div>
          <span className="subtle">Every row links back to a trajectory-level explanation</span>
        </div>
        <div className="table-pagination">
          <span className="subtle">Page {pageIndex + 1} of {totalPages} | {PAGE_SIZE} runs per page</span>
          <div className="header-actions">
            <button disabled={pageIndex === 0 || loading} onClick={() => setPageIndex((current) => Math.max(0, current - 1))}>Previous</button>
            <button disabled={pageIndex + 1 >= totalPages || loading} onClick={() => setPageIndex((current) => current + 1)}>Next</button>
          </div>
        </div>
        <div className="table-wrap table-wrap-compact">
          <table className="modern-table">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th key={header.id}>
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => {
                const run = row.original;
                return (
                  <tr key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {cell.column.id === "outcome" ? (
                          <span
                            className="pill"
                            style={{
                              background: run.outcome === "success" ? "#dcfce7" : run.outcome === "fail" ? "#fee2e2" : "#ede9fe",
                              color: run.outcome === "success" ? "#166534" : run.outcome === "fail" ? "#b91c1c" : "#6d28d9",
                            }}
                          >
                            {run.outcome}
                          </span>
                        ) : cell.column.id === "task_or_scenario" ? (
                          <div style={{ display: "grid", gap: 4 }}>
                            <span className="table-text-compact">{flexRender(cell.column.columnDef.cell, cell.getContext())}</span>
                            <div className="subtle">
                              {run.run_type ?? "untyped"} | first error: {run.first_error_step ?? "none"}
                            </div>
                          </div>
                        ) : (
                          flexRender(cell.column.columnDef.cell, cell.getContext())
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="table-pagination table-pagination-bottom">
          <span className="subtle">Showing {firstVisibleRun}-{lastVisibleRun} of {total}</span>
          <div className="header-actions">
            <button disabled={pageIndex === 0 || loading} onClick={() => setPageIndex((current) => Math.max(0, current - 1))}>Previous</button>
            <button disabled={pageIndex + 1 >= totalPages || loading} onClick={() => setPageIndex((current) => current + 1)}>Next</button>
          </div>
        </div>
      </section>
      </details>
    </main>
  );
}
