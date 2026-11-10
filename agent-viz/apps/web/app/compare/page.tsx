"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { fetchAllRuns, fetchRun, fetchSteps } from "../../lib/api";
import { alignMoments, buildMoments, isVariantInColumn } from "../../lib/comparison";
import type { AlignedColumn, CompareFilter, CompareMode, Moment } from "../../lib/comparison";
import type { RunDetail, RunRow, StepRow } from "../../lib/types";
import ComparisonGraph from "../components/ComparisonGraph";
import MomentCard from "../components/MomentCard";
import EvidenceDetails from "../components/EvidenceDetails";
import RunContext from "../components/RunContext";

interface Bundle { run: RunDetail; steps: StepRow[] }
const COLUMN_WIDTH = 216;

const TYPES: Array<{ key: StepRow["display_step_type"]; label: string }> = [
  { key: "thought", label: "Thought" }, { key: "action", label: "Action" },
  { key: "tool_call", label: "Tool call" }, { key: "observation", label: "Result" },
  { key: "planning", label: "Planning" }, { key: "research", label: "Research" },
  { key: "verification", label: "Verification" }, { key: "recovery", label: "Recovery" },
  { key: "final", label: "Final" },
];

function short(value: string | null | undefined, length = 30): string {
  if (!value) return "—";
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function statusLabel(moment: Moment): string {
  return moment.state === "error" ? "× error" : moment.state === "warning" ? "! warning" : "✓ completed";
}

function MomentDetail({ moment }: { moment: Moment }) {
  return (
    <details className="compare-raw-detail">
      <summary>Full trace text · steps {moment.start}{moment.end !== moment.start ? `–${moment.end}` : ""}</summary>
      {moment.steps.map((step) => (
        <div className="compare-raw-step" key={`${moment.id}:${step.step_idx}`}>
          <strong>Step {step.step_idx} · {step.display_step_type.replaceAll("_", " ")}</strong>
          <p>{step.text || "No text recorded"}</p>
          {step.tool_input ? <details><summary>Tool input</summary><pre>{typeof step.tool_input === "string" ? step.tool_input : JSON.stringify(step.tool_input, null, 2)}</pre></details> : null}
          {step.tool_output ? <details><summary>Tool output</summary><pre>{typeof step.tool_output === "string" ? step.tool_output : JSON.stringify(step.tool_output, null, 2)}</pre></details> : null}
          {step.source_details && Object.keys(step.source_details).length ? <details><summary>Evidence records and source details</summary><pre>{JSON.stringify(step.source_details, null, 2)}</pre></details> : null}
        </div>
      ))}
    </details>
  );
}

async function loadSteps(runId: string): Promise<StepRow[]> {
  const items: StepRow[] = [];
  const pageSize = 2000;
  for (let offset = 0; ; offset += pageSize) {
    const response = await fetchSteps(runId, { limit: pageSize, offset });
    items.push(...response.items);
    if (items.length >= response.total || response.items.length === 0) break;
  }
  return items;
}

export default function ComparePage() {
  const [runOptions, setRunOptions] = useState<RunRow[]>([]);
  const [runIds, setRunIds] = useState<string[]>([]);
  const [candidate, setCandidate] = useState("");
  const [manualId, setManualId] = useState("");
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [mode, setMode] = useState<CompareMode>("agent");
  const [filter, setFilter] = useState<CompareFilter>("all");
  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedColumnId, setSelectedColumnId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [initialized, setInitialized] = useState(false);
  const tracksRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ids = params.get("run_ids")?.split(",") ?? [params.get("left_run_id"), params.get("right_run_id")];
    setRunIds([...new Set(ids.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))]);
    setMode(params.get("view") === "step" ? "step" : "agent");
    setFilter(["all", "differences", "errors"].includes(params.get("filter") ?? "") ? params.get("filter") as CompareFilter : "all");
    const step = Number(params.get("step"));
    if (params.has("step") && Number.isFinite(step)) setSelectedStep(step);
    setSelectedRunId(params.get("anchor_run"));
    setInitialized(true);
  }, []);

  useEffect(() => {
    let active = true;
    fetchAllRuns({ sort_by: "started_at", sort_dir: "desc" }).then(({ items }) => {
      if (active) { setRunOptions(items); setCandidate(items[0]?.run_id ?? ""); }
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : "Could not list runs"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!runIds.length) { setBundles([]); setLoading(false); return; }
    let active = true;
    setLoading(true);
    setError(null);
    // A small worker pool avoids opening an unbounded number of database reads.
    const results: Bundle[] = new Array(runIds.length);
    let next = 0;
    const worker = async () => {
      while (next < runIds.length) {
        const index = next++;
        const [run, steps] = await Promise.all([fetchRun(runIds[index]), loadSteps(runIds[index])]);
        results[index] = { run, steps };
      }
    };
    Promise.all(Array.from({ length: Math.min(4, runIds.length) }, worker)).then(() => {
      if (active) setBundles(results);
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : "Could not load comparison"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [runIds]);

  useEffect(() => {
    if (!initialized) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("left_run_id"); params.delete("right_run_id");
    if (runIds.length) params.set("run_ids", runIds.join(",")); else params.delete("run_ids");
    params.set("view", mode);
    if (filter === "all") params.delete("filter"); else params.set("filter", filter);
    if (selectedStep === null) params.delete("step"); else params.set("step", String(selectedStep));
    if (selectedRunId) params.set("anchor_run", selectedRunId); else params.delete("anchor_run");
    window.history.replaceState(null, "", `/compare${params.size ? `?${params}` : ""}`);
  }, [initialized, runIds, mode, filter, selectedStep, selectedRunId]);

  const rows = useMemo(() => bundles.map(({ run, steps }) => ({ runId: run.run_id, moments: buildMoments(run.run_id, steps, mode) })), [bundles, mode]);
  const columns = useMemo(() => alignMoments(rows, mode), [rows, mode]);
  const visibleColumns = useMemo(() => columns.filter((column) => filter === "all" || (filter === "errors" ? column.hasError : column.difference !== "same")), [columns, filter]);
  const selectedIndex = useMemo(() => {
    if (selectedColumnId) { const index = visibleColumns.findIndex((column) => column.id === selectedColumnId); if (index >= 0) return index; }
    if (selectedStep !== null) { const index = visibleColumns.findIndex((column) => (selectedRunId ? [column.cells[selectedRunId]].filter(Boolean) : Object.values(column.cells)).some((moment) => moment.steps.some((step) => step.step_idx === selectedStep))); if (index >= 0) return index; }
    return 0;
  }, [visibleColumns, selectedColumnId, selectedStep, selectedRunId]);
  const selected = visibleColumns[selectedIndex] ?? null;
  const differences = columns.filter((column) => column.difference !== "same").length;
  const errorMoments = columns.filter((column) => column.hasError).length;
  const firstDifference = columns.find((column) => column.difference !== "same");
  const scenarioCount = new Set(bundles.map(({ run }) => run.scenario?.trim()).filter(Boolean)).size;

  const syncScroll = (left: number) => {
    for (const track of tracksRef.current.values()) if (Math.abs(track.scrollLeft - left) > 1) track.scrollLeft = left;
  };
  const scrollToIndex = (index: number) => syncScroll(Math.max(0, index * COLUMN_WIDTH - COLUMN_WIDTH));
  useEffect(() => {
    const left = Math.max(0, selectedIndex * COLUMN_WIDTH - COLUMN_WIDTH);
    for (const track of tracksRef.current.values()) track.scrollLeft = left;
  }, [mode, filter, selectedIndex]);
  const chooseColumn = (column: AlignedColumn, runId?: string) => {
    setSelectedColumnId(column.id);
    const anchor = (runId && column.cells[runId]) || Object.values(column.cells)[0];
    setSelectedStep(anchor?.start ?? null);
    setSelectedRunId(runId ?? anchor?.runId ?? null);
    const index = visibleColumns.findIndex((item) => item.id === column.id);
    if (index >= 0) scrollToIndex(index);
  };
  const changeMode = (nextMode: CompareMode) => {
    setSelectedColumnId(null);
    setMode(nextMode);
  };
  const changeFilter = (nextFilter: CompareFilter) => {
    setFilter(nextFilter);
    setSelectedColumnId(null);
  };
  const jump = (target: "first" | "next") => {
    const candidates = visibleColumns.map((column, index) => ({ column, index })).filter(({ column }) => column.difference !== "same");
    const match = target === "first" ? candidates[0] : candidates.find(({ index }) => index > selectedIndex) ?? candidates[0];
    if (!match) return;
    chooseColumn(match.column);
  };
  const addRun = (value: string) => {
    const id = value.trim();
    if (!id || runIds.includes(id)) return;
    setRunIds((current) => [...current, id]);
    setManualId("");
  };

  return (
    <main className="container compare-workspace compare-unified">
      <div className="compare-topline">
        <div><Link href="/" className="subtle">← Runs</Link><h1>Compare agent runs</h1><p>Follow agents or individual steps across every selected run.</p></div>
        <div className="compare-top-stats"><span><strong>{runIds.length}</strong> runs</span><span><strong>{columns.length}</strong> {mode === "agent" ? "agent visits" : "steps"}</span><span><strong>{differences}</strong> differing positions</span><span><strong>{errorMoments}</strong> error positions</span></div>
      </div>

      <section className="compare-toolbar" aria-label="Comparison controls">
        <div className="compare-add-run">
          <select aria-label="Choose run" value={candidate} onChange={(event) => setCandidate(event.target.value)}><option value="">Choose a run</option>{runOptions.map((run) => <option key={run.run_id} value={run.run_id}>{short(run.scenario ?? run.task_id, 45)} · {run.run_id}</option>)}</select>
          <button onClick={() => addRun(candidate)} disabled={!candidate || runIds.includes(candidate)}>Add</button>
          <input aria-label="Add run by ID" placeholder="Or enter run ID" value={manualId} onChange={(event) => setManualId(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addRun(manualId); }} />
          <button onClick={() => addRun(manualId)} disabled={!manualId.trim()}>Add ID</button>
        </div>
        <div className="compare-actions"><button onClick={() => { void navigator.clipboard.writeText(window.location.href); setNotice("Link copied"); }}>Copy link</button><button onClick={() => { setRunIds([]); setSelectedStep(null); }}>Clear</button></div>
      </section>
      <div className="compare-status-line" aria-live="polite">{loading ? "Loading selected runs…" : error || notice || `${runIds.length} selected · ${bundles.length} loaded`}</div>

      {bundles.length ? <details className="compare-graph-disclosure"><summary>Step mix and error growth <span>Open comparison graphs</span></summary><ComparisonGraph bundles={bundles} onSelectRun={(runId) => rowRefs.current.get(runId)?.scrollIntoView({ block: "center", behavior: "smooth" })} /></details> : null}

      <section className="compare-stage compare-unified-stage" aria-label="Trace stack comparison">
        <div className="compare-stage-head"><div><span className="section-kicker">Trace stack</span><h2>{mode === "agent" ? "Agent visits" : "Individual steps"}</h2><p>{mode === "agent" ? "One card per agent visit. Consecutive work by the same agent is grouped." : "One card per recorded step. The step number leads; its agent appears beneath it."}</p></div><div className="compare-mode-switch" role="group" aria-label="Comparison mode"><button aria-pressed={mode === "agent"} onClick={() => changeMode("agent")}>Agent mode</button><button aria-pressed={mode === "step"} onClick={() => changeMode("step")}>Step mode</button></div></div>
        <div className="compare-stage-tools"><div className="compare-filter-set" role="group" aria-label="Show positions">{(["all", "differences", "errors"] as const).map((item) => <button key={item} aria-pressed={filter === item} onClick={() => changeFilter(item)}>{item === "all" ? "All positions" : item === "differences" ? `Differences (${differences})` : `Errors (${errorMoments})`}</button>)}</div><div className="compare-stage-actions"><button onClick={() => jump("first")} disabled={!differences}>Go to first difference</button><button onClick={() => jump("next")} disabled={!differences}>Go to next difference →</button></div></div>
        <details className="compare-explainer"><summary>How are differences counted?</summary><p>One aligned position counts once if any selected run has different recorded content, evidence, tool input or output, status, or a missing activity. The buttons jump to those positions across all runs.</p></details>
        <div className="compare-legend" aria-label="Activity color legend">{TYPES.map((type) => <span key={type.key}><i className={`compare-type-${type.key}`} />{type.label}</span>)}<span><b className="compare-state-key compare-state-error">×</b>Error</span><span><b className="compare-state-key compare-state-warning">!</b>Review</span></div>
        {scenarioCount > 1 ? <p className="compare-insight"><strong>Different scenarios selected.</strong> Compare the task context before interpreting a difference.</p> : null}
        {firstDifference ? <p className="compare-insight"><strong>First differing position:</strong> {firstDifference.label} · {firstDifference.differenceFields.join(", ")}. A difference does not prove what caused the final answer.</p> : null}
        {selected && selected.difference !== "same" ? <p className="compare-selected-reason"><strong>Selected difference:</strong> {selected.differenceFields.join(" · ")}</p> : null}
        {runIds.length === 0 ? <div className="compare-empty">Add runs above to begin comparing them.</div> : null}
        {runIds.length > 0 && !loading && !error && visibleColumns.length === 0 ? <div className="compare-empty">No positions match this filter. Choose All positions to see the full comparison.</div> : null}
        {visibleColumns.length > 0 ? <>
          <div className="compare-map-label"><strong>Position map</strong><span>Amber: different · violet: missing · gray: same · red: error. Click a marker to jump; scroll the cards sideways to browse.</span></div>
          <div className="compare-position-map" aria-label="All aligned positions">{visibleColumns.map((column, index) => <button key={column.id} className={`compare-mini-${column.difference}${column.hasError ? " compare-mini-error" : ""}`} aria-label={`Position ${index + 1}: ${column.difference}${column.differenceFields.length ? `, ${column.differenceFields.join(", ")}` : ""}`} aria-pressed={selected?.id === column.id} onClick={() => chooseColumn(column)} title={`Position ${index + 1}: ${column.differenceFields.join(", ") || "same"}`} />)}</div>
          <div className="compare-unified-canvas">
            <div className="compare-unified-axis"><span>Run / outcome</span><div className="compare-track-scroll compare-axis-scroll" ref={(node) => { if (node) tracksRef.current.set("axis", node); else tracksRef.current.delete("axis"); }} onScroll={(event) => syncScroll(event.currentTarget.scrollLeft)}><div className="compare-track-grid" style={{ width: visibleColumns.length * COLUMN_WIDTH, gridTemplateColumns: `repeat(${visibleColumns.length}, ${COLUMN_WIDTH - 8}px)` }}>{visibleColumns.map((column, index) => <button key={column.id} aria-pressed={selected?.id === column.id} onClick={() => chooseColumn(column)} title={column.differenceFields.join(", ") || "Same across runs"}><strong>{mode === "step" ? column.label : `Visit ${index + 1}`}</strong><small>{column.difference === "same" ? "Same" : column.differenceFields.slice(0, 2).join(" · ")}</small></button>)}</div></div><span>Selected details in each run</span></div>
            {bundles.map(({ run, steps }, rowIndex) => {
              const current = selected?.cells[run.run_id];
              return <div className={`compare-unified-row${selectedRunId === run.run_id ? " compare-unified-row-focused" : ""}`} key={run.run_id} ref={(node) => { if (node) rowRefs.current.set(run.run_id, node); else rowRefs.current.delete(run.run_id); }}>
                <div className="compare-unified-run-label"><div><b>{rowIndex + 1}</b><Link href={`/runs/${encodeURIComponent(run.run_id)}`} title={run.run_id}>{short(run.run_id, 20)}</Link><button title={`Remove ${run.run_id}`} aria-label={`Remove ${run.run_id}`} onClick={() => setRunIds((items) => items.filter((id) => id !== run.run_id))}>×</button></div><RunContext run={run} compact /></div>
                <div className="compare-track-scroll compare-row-scroll" ref={(node) => { if (node) tracksRef.current.set(run.run_id, node); else tracksRef.current.delete(run.run_id); }} onScroll={(event) => syncScroll(event.currentTarget.scrollLeft)} aria-label={`${mode === "agent" ? "Agent visits" : "Steps"} for ${run.run_id}`}><div className="compare-track-grid" style={{ width: visibleColumns.length * COLUMN_WIDTH, gridTemplateColumns: `repeat(${visibleColumns.length}, ${COLUMN_WIDTH - 8}px)` }}>{visibleColumns.map((column) => {
                  const moment = column.cells[run.run_id];
                  return moment ? <MomentCard key={column.id} moment={moment} mode={mode} selected={selected?.id === column.id} difference={column.difference} variant={isVariantInColumn(column, run.run_id)} onClick={() => chooseColumn(column, run.run_id)} /> : <button key={column.id} className="compare-missing-card" aria-pressed={selected?.id === column.id} onClick={() => chooseColumn(column, run.run_id)}><strong>No matching {mode === "agent" ? "agent visit" : "step"}</strong><small>This run has no recorded activity at this position.</small></button>;
                })}</div></div>
                <aside className="compare-row-detail" aria-label={`Selected details for ${run.run_id}`}><span className="section-kicker">{mode === "agent" ? "Selected agent visit" : "Selected step"}</span>{current ? <><h3>{mode === "agent" ? current.agent : `Step ${current.start + 1}`}</h3><div className="compare-detail-chips"><span>{current.type.replaceAll("_", " ")}</span><span>{statusLabel(current)}</span><span>{current.start === current.end ? `#${current.start}` : `#${current.start}–${current.end}`}</span></div><EvidenceDetails moment={current} /><p>{current.summary}</p>{current.tools.length ? <small>Tools: {current.tools.join(", ")}</small> : null}<MomentDetail moment={current} /></> : <p>No corresponding activity recorded in this run at the selected position.</p>}</aside>
              </div>;
            })}
          </div>
        </> : null}
      </section>
    </main>
  );
}
