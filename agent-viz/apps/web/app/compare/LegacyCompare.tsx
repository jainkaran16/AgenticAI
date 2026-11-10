"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { fetchFailureSummary, fetchRun, fetchRuns, fetchSteps } from "../../lib/api";
import { inferStepIntent, normalizeLabel } from "../../lib/analysis";
import type { FailureSummary, RunDetail, RunRow, StepRow } from "../../lib/types";

interface TraceBundle {
  run: RunDetail;
  steps: StepRow[];
  summary: FailureSummary | null;
}

type ExpandedMap = Record<string, number | null>;
type StepTypeKey = StepRow["display_step_type"];
type ComparisonView = "agent" | "step";

interface AgentActivation {
  id: string;
  agentId: string;
  agentLabel: string;
  initials: string;
  startStep: number;
  endStep: number;
  steps: StepRow[];
  activityType: StepTypeKey;
  state: "success" | "warning" | "error";
  action: string;
  summary: string;
  passLabel: string;
  evidenceIds: string[];
  latencyMs: number | null;
  tools: string[];
}

const RUN_COLORS = ["#dc2626", "#0ea5c6", "#7c3aed", "#0f766e", "#f59e0b", "#64748b", "#be123c", "#2563eb"];

function outcomeStyle(outcome: string): { background: string; color: string } {
  if (outcome === "success") return { background: "#dcfce7", color: "#166534" };
  if (outcome === "fail") return { background: "#fee2e2", color: "#b91c1c" };
  return { background: "#ede9fe", color: "#6d28d9" };
}

function compactStepLabel(step: StepRow): string {
  if (step.tool_name) return step.tool_name;
  if (step.event_type === "user_message") return "user";
  if (step.event_type === "assistant_message") return "answer";
  if (step.event_type === "assistant_thinking") return "think";
  if (step.event_type === "tool_result") return step.error_flag ? "tool error" : "result";
  if (step.display_step_type === "planning") return "plan";
  if (step.display_step_type === "verification") return step.status === "warning" ? "verify block" : "verify";
  if (step.display_step_type === "final") return "final";
  return step.display_step_type.replace("_", " ");
}

function stepTitle(step: StepRow): string {
  const text = step.text ? ` | ${step.text.slice(0, 140)}` : "";
  const status = step.status ? ` | ${step.status}` : "";
  return `Step ${step.step_idx}: ${compactStepLabel(step)}${status}${text}`;
}

function parseMaybeJson(raw: string | Record<string, unknown> | null): string {
  if (!raw) return "";
  if (typeof raw !== "string") return JSON.stringify(raw, null, 2);
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function summarizePayload(raw: string | Record<string, unknown> | null): string {
  const parsed = parseMaybeJson(raw);
  if (!parsed) return "";
  return parsed.length > 2400 ? `${parsed.slice(0, 2400)}\n...` : parsed;
}

function PayloadBlock({ title, value }: { title: string; value: string | Record<string, unknown> | null }) {
  if (!value) return <span className="subtle">No {title.toLowerCase()}</span>;
  const parsed = parseMaybeJson(value);
  const isLarge = parsed.length > 2400;
  return (
    <details className="payload-details">
      <summary>
        <strong>{title}</strong>
        <span className="subtle">{isLarge ? "large payload" : "payload"}</span>
      </summary>
      <pre className="code-panel code-panel-compact">{isLarge ? summarizePayload(value) : parsed}</pre>
      {isLarge ? (
        <details className="payload-details payload-details-full">
          <summary>Show full payload</summary>
          <pre className="code-panel code-panel-full">{parsed}</pre>
        </details>
      ) : null}
    </details>
  );
}

function runOptionLabel(run: RunRow): string {
  const shortScenario = (run.scenario ?? run.task_id ?? "").slice(0, 72);
  return `${run.run_id.slice(0, 18)} | ${run.outcome} | ${run.num_steps} steps | ${shortScenario}`;
}

function summarizeLabels(summary: FailureSummary | null): string[] {
  if (!summary?.labels) return [];
  return [...new Set(summary.labels.map((item) => normalizeLabel(item.label)))].sort((a, b) => a.localeCompare(b));
}

function stepTypeCounts(steps: StepRow[]): Record<StepTypeKey, number> {
  return steps.reduce<Record<StepTypeKey, number>>(
    (counts, step) => {
      counts[step.display_step_type] += 1;
      return counts;
    },
    {
      thought: 0,
      action: 0,
      observation: 0,
      tool_call: 0,
      planning: 0,
      research: 0,
      verification: 0,
      recovery: 0,
      final: 0,
      unknown: 0,
    },
  );
}

const ACTIVITY_TYPE_PRIORITY: StepTypeKey[] = [
  "final",
  "recovery",
  "verification",
  "tool_call",
  "planning",
  "research",
  "thought",
  "action",
  "observation",
  "unknown",
];

function humanizeAgent(value: string): string {
  return value
    .replace(/^tool:/, "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function agentIdentity(step: StepRow): string {
  if (step.agent_id?.trim()) return step.agent_id.trim();
  if (step.tool_name?.trim()) return `tool:${step.tool_name.trim()}`;
  if (step.event_type === "user_message") return "user";
  if (step.event_type?.startsWith("assistant")) return "assistant";
  return "system";
}

function passToken(step: StepRow): string {
  return step.inferred_intent?.match(/pass\s+[123]/i)?.[0]?.toLowerCase() ?? "";
}

function evidenceIdsForSteps(steps: StepRow[]): string[] {
  const ids = new Set<string>();
  for (const step of steps) {
    const searchable = `${step.evidence_summary ?? ""} ${step.text ?? ""}`;
    for (const match of searchable.matchAll(/\b(?:EV|D)-\d+\b/g)) ids.add(match[0]);
  }
  return [...ids];
}

function activationType(steps: StepRow[]): StepTypeKey {
  return ACTIVITY_TYPE_PRIORITY.find((type) => steps.some((step) => step.display_step_type === type)) ?? "unknown";
}

function activationState(steps: StepRow[]): AgentActivation["state"] {
  if (steps.some((step) => step.error_flag || ["error", "failed", "failure", "timeout"].includes((step.status ?? "").toLowerCase()))) {
    return "error";
  }
  const warning = steps.some((step) => {
    const text = `${step.text ?? ""} ${step.error_type ?? ""}`.toLowerCase();
    return (step.status ?? "").toLowerCase() === "warning"
      || step.inferred_intent === "REQUIRES_HUMAN_REVIEW"
      || (step.inferred_intent === "assess_evidence_sufficiency" && (step.text ?? "").trim().toLowerCase() !== "sufficient")
      || /conflicting|evidence weak|evidence missing|ambiguity high|human review/.test(text);
  });
  return warning ? "warning" : "success";
}

function buildAgentActivations(steps: StepRow[]): AgentActivation[] {
  const groups: Array<{ identity: string; pass: string; steps: StepRow[] }> = [];
  for (const step of steps) {
    const identity = agentIdentity(step);
    const pass = passToken(step);
    const current = groups.at(-1);
    const startsAnotherToolCall = step.event_type === "tool_call" && current?.steps.some((item) => item.event_type === "tool_call");
    if (current && current.identity === identity && current.pass === pass && !startsAnotherToolCall) {
      current.steps.push(step);
    } else {
      groups.push({ identity, pass, steps: [step] });
    }
  }

  return groups.map((group, index) => {
    const first = group.steps[0];
    const last = group.steps[group.steps.length - 1];
    const agentLabel = humanizeAgent(group.identity);
    const initials = agentLabel.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    const actions = [...new Set(group.steps.map((step) => compactStepLabel(step)))];
    const summaries = [...new Set(group.steps.map((step) => step.text?.trim()).filter((value): value is string => Boolean(value)))];
    const pass = group.steps.map((step) => step.inferred_intent?.match(/pass\s+[123]/i)?.[0]).find(Boolean)
      ?? group.steps.map((step) => step.retry_count !== null && step.retry_count > 0 ? `retry ${step.retry_count}` : null).find(Boolean)
      ?? (group.identity === "diagnostic_harness" ? "orchestrator" : "single pass");
    const latencyValues = group.steps.map((step) => step.latency_ms).filter((value): value is number => typeof value === "number");
    return {
      id: `${group.identity}-${first.step_idx}-${last.step_idx}-${index}`,
      agentId: group.identity,
      agentLabel,
      initials: initials || "?",
      startStep: first.step_idx,
      endStep: last.step_idx,
      steps: group.steps,
      activityType: activationType(group.steps),
      state: activationState(group.steps),
      action: actions.join(" → "),
      summary: summaries.join(" · ") || "No text recorded for this activation.",
      passLabel: pass,
      evidenceIds: evidenceIdsForSteps(group.steps),
      latencyMs: latencyValues.length ? latencyValues.reduce((sum, value) => sum + value, 0) : null,
      tools: [...new Set(group.steps.map((step) => step.tool_name).filter((value): value is string => Boolean(value)))],
    };
  });
}

function activationStatusSymbol(state: AgentActivation["state"]): string {
  if (state === "error") return "×";
  if (state === "warning") return "!";
  return "✓";
}

function activationStepLabel(activity: AgentActivation): string {
  return activity.startStep === activity.endStep ? `${activity.startStep}` : `${activity.startStep}–${activity.endStep}`;
}

function cumulativeErrorPoints(steps: StepRow[], maxErrors: number, width = 344, height = 104, x0 = 28, y0 = 130): string {
  if (!steps.length) return `${x0},${y0} ${x0 + width},${y0}`;
  let cumulative = 0;
  return steps
    .map((step, index) => {
      if (step.error_flag) cumulative += 1;
      const x = x0 + (index / Math.max(steps.length - 1, 1)) * width;
      const y = y0 - (cumulative / Math.max(maxErrors, 1)) * height;
      return `${x},${y}`;
    })
    .join(" ");
}

function runDisplayLabel(runId: string, index: number): string {
  return `Run ${index + 1}: ${runId.replace(/^run_/, "").slice(0, 22)}`;
}

function runAssessment(run: RunDetail): { assessment: string; reference: string | null; confidence: number | null } {
  const metadata = typeof run.metadata === "object" && run.metadata !== null ? run.metadata : {};
  return {
    assessment: typeof metadata.answer_assessment === "string" ? metadata.answer_assessment.replaceAll("_", " ") : "not evaluated",
    reference: typeof metadata.reference_label === "string" ? metadata.reference_label : null,
    confidence: typeof metadata.confidence === "number" ? metadata.confidence : null,
  };
}

function finalErrorY(steps: StepRow[], maxErrors: number, height = 184, y0 = 218): number {
  const errors = steps.filter((step) => step.error_flag).length;
  return y0 - (errors / Math.max(maxErrors, 1)) * height;
}

function errorPointPositions(steps: StepRow[], maxErrors: number): Array<{ x: number; y: number; stepIdx: number; count: number }> {
  let cumulative = 0;
  return steps.flatMap((step, index) => {
    if (!step.error_flag) return [];
    cumulative += 1;
    return [{
      x: 54 + (index / Math.max(steps.length - 1, 1)) * 556,
      y: 218 - (cumulative / Math.max(maxErrors, 1)) * 184,
      stepIdx: step.step_idx,
      count: cumulative,
    }];
  });
}

function StepDetail({ step }: { step: StepRow }) {
  return (
    <div className="stacked-step-detail">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <strong>Step {step.step_idx}</strong>
        <span className={`trace-mini-type trace-mini-type-${step.display_step_type}`}>{step.display_step_type}</span>
        {step.tool_name ? <span className="kpi-chip">tool: {step.tool_name}</span> : null}
        {step.error_flag ? <span className="pill" style={{ background: "#fee2e2", color: "#b91c1c" }}>error</span> : null}
        {step.retry_count !== null ? <span className="kpi-chip">retry: {step.retry_count}</span> : null}
        {step.status ? <span className="kpi-chip">status: {step.status}</span> : null}
      </div>
      <div className="subtle" style={{ marginBottom: 8 }}>intent: {inferStepIntent(step)}</div>
      <p className="step-text-compact">{step.text || "(no text)"}</p>
      {(step.tool_input || step.tool_output) ? (
        <div className="analysis-grid" style={{ marginTop: 10 }}>
          <PayloadBlock title="Tool input" value={step.tool_input} />
          <PayloadBlock title="Tool output" value={step.tool_output} />
        </div>
      ) : null}
    </div>
  );
}

function ActivationDetail({ activity }: { activity: AgentActivation }) {
  return (
    <aside className="agent-activation-detail" aria-live="polite">
      <div className="agent-activation-detail-head">
        <span className={`trace-mini-type trace-mini-type-${activity.activityType}`}>{activity.activityType.replaceAll("_", " ")}</span>
        <strong>steps {activationStepLabel(activity)}</strong>
      </div>
      <h3>{activity.agentLabel}</h3>
      <div className="subtle">{activity.action}</div>
      <div className="agent-activation-facts">
        <div><span>status</span><strong>{activationStatusSymbol(activity.state)} {activity.state}</strong></div>
        <div><span>pass</span><strong>{activity.passLabel}</strong></div>
        <div><span>evidence</span><strong>{activity.evidenceIds.length || "-"}</strong></div>
        <div><span>latency</span><strong>{activity.latencyMs === null ? "-" : `${activity.latencyMs.toFixed(2)} ms`}</strong></div>
      </div>
      <div className="agent-activation-summary">
        <span>Activation result</span>
        <p>{activity.summary}</p>
      </div>
      {activity.tools.length ? <div className="subtle">tools: {activity.tools.join(", ")}</div> : null}
      {activity.evidenceIds.length ? <div className="subtle">evidence: {activity.evidenceIds.join(", ")}</div> : null}
      <details className="agent-raw-steps">
        <summary>Underlying raw steps ({activity.steps.length})</summary>
        <div>
          {activity.steps.map((step) => (
            <article key={`${activity.id}-${step.step_idx}`}>
              <header>
                <strong>Step {step.step_idx}</strong>
                <span>{step.display_step_type.replaceAll("_", " ")}</span>
                {step.status ? <span>{step.status}</span> : null}
              </header>
              <p>{step.text || "(no text)"}</p>
              {step.intended_next_action ? <small>next: {step.intended_next_action}</small> : null}
              {(step.tool_input || step.tool_output) ? (
                <div className="agent-raw-payloads">
                  <PayloadBlock title="Tool input" value={step.tool_input} />
                  <PayloadBlock title="Tool output" value={step.tool_output} />
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </details>
    </aside>
  );
}

export default function LegacyComparePage() {
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [selectedRunIds, setSelectedRunIds] = useState<string[]>([]);
  const [candidateRunId, setCandidateRunId] = useState("");
  const [bundles, setBundles] = useState<TraceBundle[]>([]);
  const [expanded, setExpanded] = useState<ExpandedMap>({});
  const [comparisonView, setComparisonView] = useState<ComparisonView>("agent");
  const [queryReady, setQueryReady] = useState(false);
  const [selectedActivities, setSelectedActivities] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const runIdsParam = params.get("run_ids");
    const selectedFromQuery = runIdsParam
      ? runIdsParam.split(",").map((item) => item.trim()).filter(Boolean)
      : [params.get("left_run_id"), params.get("right_run_id")].filter(Boolean) as string[];
    if (selectedFromQuery.length) {
      setSelectedRunIds([...new Set(selectedFromQuery)]);
    }
    setComparisonView(params.get("view") === "step" ? "step" : "agent");
    setQueryReady(true);
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchRuns({ limit: 500, offset: 0, sort_by: "started_at", sort_dir: "desc" })
      .then((res) => {
        if (!mounted) return;
        setRuns(res.items);
        setCandidateRunId(res.items[0]?.run_id ?? "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load runs"));
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!queryReady) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("left_run_id"); params.delete("right_run_id");
    if (selectedRunIds.length) params.set("run_ids", selectedRunIds.join(",")); else params.delete("run_ids");
    params.set("view", comparisonView);
    window.history.replaceState(null, "", `/v1/compare${params.size ? `?${params}` : ""}`);
  }, [queryReady, selectedRunIds, comparisonView]);

  useEffect(() => {
    if (!selectedRunIds.length) {
      setBundles([]);
      return;
    }
    let mounted = true;
    setLoading(true);
    setError(null);
    Promise.all(
      selectedRunIds.map(async (runId) => {
        const [run, stepsResponse, summary] = await Promise.all([
          fetchRun(runId),
          fetchSteps(runId, { limit: 20000, offset: 0 }),
          fetchFailureSummary(runId).catch(() => null),
        ]);
        return { run, steps: stepsResponse.items, summary };
      }),
    )
      .then((items) => {
        if (!mounted) return;
        setBundles(items);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : "Failed to load selected traces");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedRunIds]);

  const totalSteps = useMemo(() => bundles.reduce((sum, item) => sum + item.steps.length, 0), [bundles]);
  const totalErrors = useMemo(() => bundles.reduce((sum, item) => sum + item.steps.filter((step) => step.error_flag).length, 0), [bundles]);
  const maxErrorsPerRun = useMemo(() => Math.max(...bundles.map((bundle) => bundle.steps.filter((step) => step.error_flag).length), 1), [bundles]);
  const sharedLabels = useMemo(() => {
    if (bundles.length < 2) return [];
    const labelSets = bundles.map((bundle) => new Set(summarizeLabels(bundle.summary)));
    return [...labelSets[0]].filter((label) => labelSets.every((set) => set.has(label))).sort((a, b) => a.localeCompare(b));
  }, [bundles]);

  const addRun = () => {
    if (!candidateRunId || selectedRunIds.includes(candidateRunId)) return;
    setSelectedRunIds((current) => [...current, candidateRunId]);
  };

  const removeRun = (runId: string) => {
    setSelectedRunIds((current) => current.filter((item) => item !== runId));
    setExpanded((current) => {
      const copy = { ...current };
      delete copy[runId];
      return copy;
    });
    setSelectedActivities((current) => {
      const copy = { ...current };
      delete copy[runId];
      return copy;
    });
  };

  const clearSelection = () => {
    setSelectedRunIds([]);
    setBundles([]);
    setExpanded({});
    setSelectedActivities({});
  };

  const copyShareLink = () => {
    if (typeof window === "undefined") return;
    void navigator.clipboard.writeText(window.location.href);
    setShareNotice("Copied compare view URL.");
    window.setTimeout(() => setShareNotice(""), 1800);
  };

  const toggleStep = (runId: string, stepIdx: number) => {
    setExpanded((current) => ({ ...current, [runId]: current[runId] === stepIdx ? null : stepIdx }));
  };

  return (
    <main className="container compare-page">
      <div style={{ marginBottom: 12 }}>
        <Link href={`/compare?run_ids=${encodeURIComponent(selectedRunIds.join(","))}`} style={{ textDecoration: "underline", color: "#334155" }}>Switch to Version 2 →</Link>
      </div>

      <section className="hero-panel" style={{ marginBottom: 12 }}>
        <div>
          <p className="eyebrow">Compare Runs</p>
          <h1 className="hero-title" style={{ fontSize: 30 }}>Stacked Trace Comparison</h1>
          <p className="hero-copy">
            Add several runs and compare them as compact execution ribbons. Expand only the steps you need,
            so long traces stay visible without scrolling through every card.
          </p>
          <div className="hero-stat-grid" style={{ marginTop: 18 }}>
            <div className="hero-stat-card">
              <span className="hero-stat-label">Selected runs</span>
              <strong className="hero-stat-value">{bundles.length}</strong>
            </div>
            <div className="hero-stat-card">
              <span className="hero-stat-label">Trace steps</span>
              <strong className="hero-stat-value">{totalSteps}</strong>
            </div>
            <div className="hero-stat-card">
              <span className="hero-stat-label">Error steps</span>
              <strong className="hero-stat-value">{totalErrors}</strong>
            </div>
          </div>
        </div>
        <div className="hero-actions">
          <button className="btn-primary" onClick={copyShareLink}>Copy share link</button>
          {shareNotice ? <span className="subtle" style={{ color: "#166534" }}>{shareNotice}</span> : null}
        </div>
      </section>

      <section className="panel" style={{ padding: 16, marginBottom: 12 }}>
        <div className="section-caption">
          <div>
            <span className="section-kicker">Comparison Setup</span>
            <h2 className="section-title">Add Multiple Runs</h2>
          </div>
          <span className="subtle">Stack selected traces line by line</span>
        </div>
        <div className="compare-add-row">
          <select value={candidateRunId} onChange={(event) => setCandidateRunId(event.target.value)}>
            {runs.map((run) => (
              <option key={run.run_id} value={run.run_id}>{runOptionLabel(run)}</option>
            ))}
          </select>
          <button onClick={addRun} disabled={!candidateRunId || selectedRunIds.includes(candidateRunId)}>Add run</button>
          <button onClick={clearSelection} disabled={!selectedRunIds.length}>Clear</button>
        </div>
        <div className="timeline-legend" style={{ marginTop: 12 }}>
          <span><i className="legend-dot timeline-dot-thought" />thought</span>
          <span><i className="legend-dot timeline-dot-tool_call" />tool call</span>
          <span><i className="legend-dot timeline-dot-observation" />result</span>
          <span><i className="legend-dot timeline-dot-action" />answer</span>
          <span><i className="legend-dot timeline-dot-planning" />planning</span>
          <span><i className="legend-dot timeline-dot-research" />research</span>
          <span><i className="legend-dot timeline-dot-verification" />verification</span>
          <span><i className="legend-dot timeline-dot-recovery" />recovery</span>
          <span><i className="legend-dot timeline-dot-final" />final</span>
          <span><i className="legend-dot timeline-dot-error" />error</span>
        </div>
        {error ? <p style={{ color: "#b91c1c", marginTop: 12 }}>{error}</p> : null}
      </section>

      {bundles.length ? (
        <section className="panel" style={{ padding: 16, marginBottom: 12 }}>
          <div className="section-caption">
            <div>
              <span className="section-kicker">Comparison Graphs</span>
              <h2 className="section-title">Step Mix & Error Growth</h2>
            </div>
            <span className="subtle">Bars compare step types; lines show cumulative errors over the run</span>
          </div>
          <div className="compare-single-chart">
            <svg viewBox="0 0 760 270" className="compare-line-chart" aria-label="Combined cumulative error graph">
              <rect x="54" y="34" width="556" height="184" className="compare-plot-bg" />
              {[0, 25, 50, 75, 100].map((tick) => {
                const x = 54 + (tick / 100) * 556;
                return (
                  <g key={`x-${tick}`}>
                    <line x1={x} x2={x} y1="34" y2="218" className="grid-line" />
                    <text x={x} y="237" textAnchor="middle" className="axis-tick-label">{tick}%</text>
                  </g>
                );
              })}
              {Array.from({ length: maxErrorsPerRun + 1 }, (_, tick) => {
                const y = 218 - (tick / Math.max(maxErrorsPerRun, 1)) * 184;
                return (
                  <g key={`y-${tick}`}>
                    <line x1="54" x2="610" y1={y} y2={y} className="grid-line" />
                    <text x="42" y={y + 4} textAnchor="end" className="axis-tick-label">{tick}</text>
                  </g>
                );
              })}
              <line x1="54" y1="218" x2="610" y2="218" className="axis-line" />
              <line x1="54" y1="34" x2="54" y2="218" className="axis-line" />
              {bundles.map((bundle, index) => {
                const color = RUN_COLORS[index % RUN_COLORS.length];
                const errorPoints = errorPointPositions(bundle.steps, maxErrorsPerRun);
                return errorPoints.map((point) => (
                  <circle
                    key={`error-point-${bundle.run.run_id}-${point.stepIdx}`}
                    cx={point.x}
                    cy={point.y}
                    r="4.5"
                    fill={color}
                    stroke="#ffffff"
                    strokeWidth="2"
                  >
                    <title>{`Run ${index + 1}, step ${point.stepIdx}: cumulative errors ${point.count}`}</title>
                  </circle>
                ));
              })}
              {bundles.map((bundle, index) => {
                const color = RUN_COLORS[index % RUN_COLORS.length];
                const errorCount = bundle.steps.filter((step) => step.error_flag).length;
                const y = finalErrorY(bundle.steps, maxErrorsPerRun);
                return (
                  <g key={`combined-line-${bundle.run.run_id}`}>
                    <polyline
                      points={cumulativeErrorPoints(bundle.steps, maxErrorsPerRun, 556, 184, 54, 218)}
                      fill="none"
                      stroke={color}
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="610" cy={y} r="5" fill={color} />
                    <text x="624" y={y + 4} className="compare-direct-label">
                      {`Run ${index + 1}: ${errorCount} errors`}
                    </text>
                  </g>
                );
              })}
              <text x="332" y="260" textAnchor="middle" className="axis-label">progress through run</text>
              <text x="16" y="126" textAnchor="middle" className="axis-label" transform="rotate(-90 16 126)">cumulative errors</text>
            </svg>
            <div className="compare-run-summary">
              {bundles.map((bundle, index) => {
                const color = RUN_COLORS[index % RUN_COLORS.length];
                const counts = stepTypeCounts(bundle.steps);
                const assessment = runAssessment(bundle.run);
                return (
                  <div key={`summary-${bundle.run.run_id}`} className="compare-run-summary-row" style={{ borderLeftColor: color }}>
                    <strong><span className="run-color-dot" style={{ background: color }} />{runDisplayLabel(bundle.run.run_id, index)}</strong>
                    <span>{bundle.run.outcome}</span>
                    <span>steps {bundle.steps.length}</span>
                    <span>errors {bundle.steps.filter((step) => step.error_flag).length}</span>
                    <span>tools {counts.tool_call}</span>
                    <span>answers {counts.action}</span>
                    <span>{assessment.assessment}</span>
                    {assessment.reference ? <span>reference {assessment.reference}</span> : null}
                    {assessment.confidence !== null ? <span>confidence {(assessment.confidence * 100).toFixed(1)}%</span> : null}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      <section className="panel" style={{ padding: 16, marginBottom: 12 }}>
        <div className="section-caption">
          <div>
            <span className="section-kicker">Trace Stack</span>
            <h2 className="section-title">{comparisonView === "agent" ? "Agent Activation Trajectories" : "Line-by-Line Trajectories"}</h2>
          </div>
          <div className="compare-view-controls">
            <div className="compare-view-switch" role="group" aria-label="Comparison view">
              <button type="button" aria-pressed={comparisonView === "agent"} onClick={() => setComparisonView("agent")}>Agent view</button>
              <button type="button" aria-pressed={comparisonView === "step"} onClick={() => setComparisonView("step")}>Step view</button>
            </div>
            <span className="subtle">{loading ? "Loading traces..." : comparisonView === "agent" ? "Select an activation to inspect its raw steps" : "Click any step to expand details"}</span>
          </div>
        </div>

        {bundles.length === 0 && !loading ? (
          <div className="subtle">Add one or more runs to compare their traces.</div>
        ) : null}

        <div className="stacked-trace-list">
          {bundles.map((bundle) => {
            const expandedStepIdx = expanded[bundle.run.run_id];
            const expandedStep = bundle.steps.find((step) => step.step_idx === expandedStepIdx) ?? null;
            const activities = buildAgentActivations(bundle.steps);
            const requestedActivityId = selectedActivities[bundle.run.run_id];
            const selectedActivity = activities.find((activity) => activity.id === requestedActivityId) ?? activities[0] ?? null;
            const labels = summarizeLabels(bundle.summary);
            const firstErrorStep = bundle.steps.find((step) => step.error_flag);
            if (comparisonView === "agent") {
              return (
                <article key={bundle.run.run_id} className="agent-compare-row">
                  <div className="stacked-trace-meta">
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="pill" style={outcomeStyle(bundle.run.outcome)}>{bundle.run.outcome}</span>
                      {bundle.run.failure_category ? <span className="kpi-chip">{bundle.run.failure_category}</span> : null}
                    </div>
                    <a href={`/v1/runs/${encodeURIComponent(bundle.run.run_id)}`} className="agent-run-link">{bundle.run.run_id}</a>
                    <div className="subtle agent-run-scenario">{bundle.run.scenario ?? bundle.run.task_id ?? "-"}</div>
                    <div className="subtle">{activities.length} activations from {bundle.steps.length} raw steps</div>
                    <div className="subtle">errors {bundle.steps.filter((step) => step.error_flag).length} | first error {firstErrorStep?.step_idx ?? "-"}</div>
                    <button onClick={() => removeRun(bundle.run.run_id)}>Remove</button>
                  </div>

                  <div className="agent-activation-main">
                    <div className="agent-activation-track" aria-label={`Agent activations for ${bundle.run.run_id}`}>
                      {activities.map((activity) => (
                        <button
                          type="button"
                          key={activity.id}
                          aria-pressed={selectedActivity?.id === activity.id}
                          className={`agent-activation-card agent-activation-${activity.activityType} agent-activation-state-${activity.state}`}
                          onClick={() => setSelectedActivities((current) => ({ ...current, [bundle.run.run_id]: activity.id }))}
                        >
                          <span className="agent-activation-card-head">
                            <b>{activity.initials}</b>
                            <em>{activationStepLabel(activity)}</em>
                          </span>
                          <strong>{activity.agentLabel}</strong>
                          <small>{activity.action}</small>
                          <span className="agent-activation-card-signals">
                            <b>{activationStatusSymbol(activity.state)}</b>
                            <em>e {activity.evidenceIds.length}</em>
                            <em>{activity.passLabel.replace("Pass ", "P")}</em>
                            {activity.latencyMs !== null ? <em>{activity.latencyMs < 1 ? "<1" : activity.latencyMs.toFixed(0)}ms</em> : null}
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="compare-label-wrap agent-compare-labels">
                      {labels.length ? labels.map((label) => <span key={`${bundle.run.run_id}-${label}`} className="kpi-chip">{label}</span>) : <span className="subtle">no labels</span>}
                    </div>
                  </div>

                  {selectedActivity ? <ActivationDetail activity={selectedActivity} /> : <div className="subtle">No activation available.</div>}
                </article>
              );
            }
            return (
              <article key={bundle.run.run_id} className="stacked-trace-row">
                <div className="stacked-trace-meta">
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="pill" style={outcomeStyle(bundle.run.outcome)}>{bundle.run.outcome}</span>
                    {bundle.run.failure_category ? <span className="kpi-chip">{bundle.run.failure_category}</span> : null}
                  </div>
                  <a href={`/v1/runs/${encodeURIComponent(bundle.run.run_id)}`} style={{ textDecoration: "underline", color: "#0f172a", fontWeight: 700 }}>
                    {bundle.run.run_id}
                  </a>
                  <div className="subtle">{bundle.run.scenario ?? bundle.run.task_id ?? "-"}</div>
                  <div className="subtle">steps {bundle.steps.length} | errors {bundle.steps.filter((step) => step.error_flag).length} | first error {firstErrorStep?.step_idx ?? "-"}</div>
                  <button onClick={() => removeRun(bundle.run.run_id)}>Remove</button>
                </div>

                <div className="stacked-trace-main">
                  <div className="trace-ribbon trace-ribbon-stacked">
                    {bundle.steps.map((step) => (
                      <button
                        key={`${bundle.run.run_id}-${step.step_idx}`}
                        className={`trace-node trace-node-${step.display_step_type}${step.error_flag ? " trace-node-error" : ""}${expandedStepIdx === step.step_idx ? " trace-node-selected" : ""}`}
                        title={stepTitle(step)}
                        onClick={() => toggleStep(bundle.run.run_id, step.step_idx)}
                      >
                        <span className="trace-node-index">{step.step_idx}</span>
                        <span className="trace-node-label">{compactStepLabel(step)}</span>
                      </button>
                    ))}
                  </div>
                  <div className="compare-label-wrap" style={{ marginTop: 10 }}>
                    {labels.length ? labels.map((label) => <span key={`${bundle.run.run_id}-${label}`} className="kpi-chip">{label}</span>) : <span className="subtle">no labels</span>}
                  </div>
                  {expandedStep ? <StepDetail step={expandedStep} /> : null}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {bundles.length >= 2 ? (
        <section className="panel" style={{ padding: 16 }}>
          <div className="section-caption">
            <div>
              <span className="section-kicker">Cross-Run Signals</span>
              <h2 className="section-title">Shared Failure Evidence</h2>
            </div>
            <span className="subtle">Labels that appear across every selected trace</span>
          </div>
          <div className="compare-label-wrap">
            {sharedLabels.length ? sharedLabels.map((label) => <span key={label} className="kpi-chip">{label}</span>) : <span className="subtle">No shared labels across all selected traces.</span>}
          </div>
        </section>
      ) : null}
    </main>
  );
}
