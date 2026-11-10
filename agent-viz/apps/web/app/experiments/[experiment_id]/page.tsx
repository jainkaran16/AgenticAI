"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchExperiment } from "../../../lib/api";
import type { ExperimentResponse } from "../../../lib/types";

const ANSWER_COLORS: Record<string, string> = { "Bearing Wear": "#0f766e", "Rotor Imbalance": "#d97706", "Gearbox Degradation": "#7c3aed" };
const STAGE_COLORS: Record<string, string> = { query_prep: "#64748b", initial_rag: "#0284c7", numerical_analysis: "#7c3aed", phase1: "#2563eb", verification: "#0f766e", evidence_check: "#e11d48", targeted_rag: "#0284c7", ambiguity: "#d97706", final_coordinator: "#2563eb", claim_validation: "#0f766e", review_gate: "#e11d48", final_outcome: "#111827" };
const STAGE_HELP: Record<string, string> = {
  query_prep: "Prepares the input and sensor values for analysis.",
  initial_rag: "Retrieves the first set of relevant evidence.",
  numerical_analysis: "Ranks the possible diagnoses using that evidence.",
  phase1: "A specialist agent independently analyzes the case.",
  verification: "Checks whether the current leading diagnosis is supported.",
  evidence_check: "Looks for weak, insufficient, or conflicting evidence.",
  targeted_rag: "Retrieves additional evidence to resolve uncertainty.",
  targeted_rerun: "Repeats the diagnosis using the additional evidence.",
  ambiguity: "Measures how much uncertainty remains.",
  final_coordinator: "Combines the agent findings into a recommendation.",
  claim_validation: "Checks whether the final claims have evidence.",
  review_gate: "Decides whether a human needs to review the run.",
  final_outcome: "Records the final answer and confidence.",
};
const colorFor = (answer: string) => ANSWER_COLORS[answer] ?? "#64748b";
const pct = (value: number) => `${Math.round(value * 100)}%`;
const shortStage = (stage: string) => stage.replace("initial_rag", "retrieve").replace("numerical_analysis", "score").replace("final_coordinator", "finalize").replace("claim_validation", "validate").replace("final_outcome", "answer").replaceAll("_", " ");

export default function ExperimentPage({ params }: { params: { experiment_id: string } }) {
  const [data, setData] = useState<ExperimentResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedStep, setSelectedStep] = useState(1);
  const [modeFilter, setModeFilter] = useState("all");
  const [topKFilter, setTopKFilter] = useState("all");
  useEffect(() => { fetchExperiment(params.experiment_id).then(setData).catch((err) => setError(err instanceof Error ? err.message : "Failed to load experiment")); }, [params.experiment_id]);
  const step = useMemo(() => data?.step_divergence.find((item) => item.step_index === selectedStep) ?? null, [data, selectedStep]);
  if (error) return <main className="container"><div className="panel section-card"><strong>{error}</strong></div></main>;
  if (!data) return <main className="container"><div className="panel section-card">Loading experiment…</div></main>;

  const compareIds = data.representative_run_ids.join(",");
  const dataModes = [...new Set(data.runs.map((run) => run.data_mode))].sort();
  const topKValues = [...new Set(data.runs.map((run) => run.top_k))].sort((a, b) => a - b);
  const visibleRuns = data.runs.filter((run) => (modeFilter === "all" || run.data_mode === modeFilter) && (topKFilter === "all" || String(run.top_k) === topKFilter));
  const visibleAnswers = visibleRuns.reduce<Record<string, number>>((counts, run) => { counts[run.answer] = (counts[run.answer] ?? 0) + 1; return counts; }, {});
  const maxAnswerCount = Math.max(...Object.values(visibleAnswers), 1);
  const answerVariesByMode = new Set(data.mode_summaries.map((mode) => mode.dominant_answer)).size > 1;
  const allNeedReview = data.runs.every((run) => /review/i.test(run.review_decision));
  const firstDivergence = data.step_divergence.find((item) => item.distinct_variants > 1)?.step_index;
  const firstDiagnosisChange = data.step_divergence.find((item) => item.stage === "numerical_analysis" && item.distinct_variants > 1)?.step_index;
  return (
    <main className="container experiment-compact-page">
      <section className="experiment-compact-head">
        <div><div className="eyebrow">{data.run_count} traces · controlled input</div><h1>Run comparison</h1><p>What changed, where it changed, and whether it affected the answer.</p></div>
        <a className="button-link" href={`/compare?run_ids=${compareIds}`}>Compare representative runs</a>
      </section>

      <div className="experiment-filter-bar"><label>Evidence source <select value={modeFilter} onChange={(event) => setModeFilter(event.target.value)}><option value="all">All sources</option>{dataModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}</select></label><label>Top k <select value={topKFilter} onChange={(event) => setTopKFilter(event.target.value)}><option value="all">All values</option>{topKValues.map((topK) => <option key={topK} value={String(topK)}>{topK}</option>)}</select></label><span>{visibleRuns.length} of {data.run_count} runs shown in answer summary</span></div>

      <section className="panel experiment-dashboard-summary">
        <div className="experiment-summary-block">
          <div className="eyebrow">Final answers</div>
          <div className="experiment-simple-bars">{Object.entries(visibleAnswers).sort((a, b) => b[1] - a[1]).map(([answer, count]) => <div key={answer} className="experiment-simple-bar"><span>{answer}</span><div><i style={{ width: `${(count / maxAnswerCount) * 100}%`, background: colorFor(answer) }} /></div><strong>{count}</strong></div>)}</div>
        </div>
        <div className="experiment-summary-block">
          <div className="eyebrow">Retrieval comparison</div>
          <div className="experiment-mode-summary">{data.mode_summaries.map((mode) => <div key={mode.data_mode}><span>{mode.data_mode}</span><strong style={{ color: colorFor(mode.dominant_answer) }}>{mode.dominant_answer}</strong><small>{mode.run_count} runs · {pct(mode.average_confidence)}</small></div>)}</div>
        </div>
        <div className="experiment-summary-block experiment-summary-verdict">
          <div className="eyebrow">Result</div>
          <p><strong>Across evidence sources:</strong> {answerVariesByMode ? "dominant answers differ" : "dominant answer is the same"}</p>
          <p><strong>Current selection:</strong> {Object.keys(visibleAnswers).length} distinct answer{Object.keys(visibleAnswers).length === 1 ? "" : "s"}</p>
          <p><strong>Review:</strong> {allNeedReview ? "all runs requested review" : "review decisions vary"}</p>
          <small>Confidence is a recorded system score, not a calibrated probability.</small>
        </div>
      </section>

      <section className="panel experiment-run-browser"><div className="experiment-section-head"><div><div className="eyebrow">Filtered traces</div><h2>Runs behind the answer summary</h2></div><span>{visibleRuns.length} runs</span></div><div className="experiment-run-grid">{visibleRuns.map((run) => <a key={run.run_id} href={`/runs/${run.run_id}`}><strong>{run.data_mode} · top k {run.top_k}</strong><span style={{ color: colorFor(run.answer) }}>{run.answer}</span><small>{run.review_decision.replaceAll("_", " ")} · score {pct(run.confidence)}</small></a>)}</div></section>

      <details className="panel experiment-setup">
        <summary><strong>Experiment setup</strong><span>Same input · 2 changed factors · fixed agent team</span></summary>
        <div className="experiment-setup-grid">
          <div><small>Controlled input</small><p>{data.manifest.controlled_input}</p></div>
          <div><small>Changed</small><p>{Object.entries(data.manifest.factors).map(([name, values]) => `${name}: ${Array.isArray(values) ? values.join(", ") : String(values)}`).join(" · ")}</p></div>
          <div><small>Held constant / limitations</small><p>{data.manifest.limitations.join(" ")}</p></div>
        </div>
      </details>

      <section className="panel experiment-compact-panel">
        <div className="experiment-section-head"><div><div className="eyebrow">Full experiment · {data.run_count} runs</div><h2>Where did the agent's decision change?</h2></div><span>• separates final-answer groups</span></div>
        <div className="experiment-divergence-chart" aria-label="Changed runs at each execution step">
          {data.step_divergence.map((item) => { const ratio = item.run_count ? item.changed_runs / item.run_count : 0; const marker = item.step_index === firstDivergence ? "1" : item.step_index === firstDiagnosisChange ? "2" : null; return <button key={item.step_index} onClick={() => setSelectedStep(item.step_index)} className={`${selectedStep === item.step_index ? "selected" : ""} ${item.answer_linked ? "answer-linked" : ""} ${marker ? "milestone" : ""}`} title={`Step ${item.step_index + 1}: ${item.changed_runs}/${item.run_count} meaningfully differ, ${item.distinct_variants} variants, ${pct(item.answer_link_score)} answer separation`}><span className="experiment-divergence-value">{item.changed_runs}{marker ? <sup>{marker}</sup> : null}</span><div><i style={{ height: `${Math.max(3, ratio * 100)}%` }} /></div><b>{item.step_index + 1}</b></button>; })}
        </div>
        <div className="experiment-milestones"><span><b>1</b> First evidence divergence · Step {(firstDivergence ?? 0) + 1}</span><span><b>2</b> First diagnosis change · Step {(firstDiagnosisChange ?? 0) + 1}</span></div>
        {step ? <div className="experiment-step-variants"><div className="experiment-selected-step"><strong>Step {step.step_index + 1}: {shortStage(step.stage)}</strong><p>{STAGE_HELP[step.stage] ?? "Runs this part of the agent workflow."}</p><small>Action: {step.action}</small><span>{step.changed_runs} different decisions · {step.distinct_variants} variants</span><em className={step.answer_linked ? "strong" : ""}>{step.answer_linked ? `${pct(step.answer_link_score)} answer separation in this experiment` : "No additional answer separation"}</em>{step.answer_linked ? <small>Association, not proof of causation</small> : null}{step.raw_distinct_variants > step.distinct_variants ? <small>{step.raw_distinct_variants} raw variants simplified</small> : null}</div><div className="experiment-step-compare">{data.representative_traces.map((trace) => { const traceStep = trace.steps.find((item) => item.step_index === selectedStep); return <div key={trace.run_id}><header><strong>{trace.data_mode}</strong><span style={{ color: colorFor(trace.answer) }}>Final: {trace.answer}</span></header><p title={traceStep?.summary ?? "No step recorded"}>{traceStep?.summary ?? "No step recorded"}</p><small>{traceStep?.action ?? "Unknown action"}</small></div>; })}</div></div> : null}
        <div className="experiment-causal-inline"><strong>Recorded sequence:</strong> {data.step_divergence.filter((item) => ["initial_rag", "numerical_analysis", "verification", "final_outcome"].includes(item.stage)).map((item) => shortStage(item.stage)).join(" → ")}. The chart shows association, not proof of cause.</div>
      </section>

      <section className="panel experiment-compact-panel">
        <div className="experiment-section-head"><div><div className="eyebrow">Step comparison</div><h2>Representative execution ribbons</h2></div><span>Three runs represent the three retrieval configurations</span></div>
        <div className="experiment-ribbon-legend">{data.step_divergence.map((item) => <span key={item.step_index}>{item.step_index + 1}<small>{shortStage(item.stage)}</small></span>)}</div>
        {data.representative_traces.map((trace) => <div className="experiment-ribbon-row" key={trace.run_id}><div className="experiment-ribbon-label"><strong>{trace.data_mode}</strong><span style={{ color: colorFor(trace.answer) }}>{trace.answer}</span><small>{pct(trace.confidence)}</small></div><div className="experiment-ribbon">{trace.steps.map((traceStep) => <button key={traceStep.step_index} onClick={() => setSelectedStep(traceStep.step_index)} className={selectedStep === traceStep.step_index ? "selected" : ""} style={{ background: STAGE_COLORS[traceStep.stage] ?? "#64748b" }} title={`Step ${traceStep.step_index + 1}: ${traceStep.summary}`}>{traceStep.step_index + 1}</button>)}</div><a href={`/runs/${trace.run_id}`}>Inspect</a></div>)}
      </section>
    </main>
  );
}
