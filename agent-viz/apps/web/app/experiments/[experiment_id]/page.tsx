"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchExperiment } from "../../../lib/api";
import type { ExperimentResponse } from "../../../lib/types";

const ANSWER_COLORS: Record<string, string> = { "Normal Operation": "#0f766e", "Bearing Wear": "#0284c7", "Rotor Imbalance": "#d97706", "Gearbox Degradation": "#7c3aed", "Lubrication Degradation": "#c2410c", "Seal Failure": "#be123c", "Valve Blockage": "#475569" };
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
  const [sensorFilter, setSensorFilter] = useState("all");
  useEffect(() => { fetchExperiment(params.experiment_id).then(setData).catch((err) => setError(err instanceof Error ? err.message : "Failed to load experiment")); }, [params.experiment_id]);
  const step = useMemo(() => data?.step_divergence.find((item) => item.step_index === selectedStep) ?? null, [data, selectedStep]);
  if (error) return <main className="container"><div className="panel section-card"><strong>{error}</strong></div></main>;
  if (!data) return <main className="container"><div className="panel section-card">Loading experiment…</div></main>;

  const compareIds = data.representative_run_ids.join(",");
  const isSensorExperiment = data.experiment_type === "sensor_sensitivity";
  const dataModes = [...new Set(data.runs.map((run) => run.data_mode))].sort();
  const topKValues = [...new Set(data.runs.map((run) => run.top_k))].sort((a, b) => a - b);
  const sensors = data.sensor_summaries.map((item) => item.sensor_name);
  const chartSensor = sensorFilter === "all" ? null : data.sensor_summaries.find((item) => item.sensor_name === sensorFilter) ?? null;
  const visibleRuns = data.runs.filter((run) => isSensorExperiment
    ? sensorFilter === "all" || run.sensor_name === sensorFilter
    : (modeFilter === "all" || run.data_mode === modeFilter) && (topKFilter === "all" || String(run.top_k) === topKFilter));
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

      <details className="panel experiment-setup experiment-setup-top">
        <summary><strong>Experiment setup</strong><span>{isSensorExperiment ? `${data.run_count} runs · same scenario · one sensor changes per run · agent settings fixed` : `${data.run_count} runs · same input · 2 changed factors · fixed agent team`}</span></summary>
        <div className="experiment-setup-grid">
          <div><small>{isSensorExperiment ? "Controlled scenario" : "Controlled input"}</small><p>{data.manifest.controlled_input}</p></div>
          <div><small>Changed</small><p>{Object.entries(data.manifest.factors).map(([name, values]) => `${name}: ${Array.isArray(values) ? values.join(", ") : String(values)}`).join(" · ")}</p></div>
          <div><small>Held constant / limitations</small><p>{data.manifest.limitations.join(" ")}</p></div>
        </div>
      </details>

      <div className="experiment-filter-bar">
        {isSensorExperiment ? <label>Sensor <select value={sensorFilter} onChange={(event) => setSensorFilter(event.target.value)}><option value="all">All sensors</option>{sensors.map((sensor) => <option key={sensor} value={sensor}>{sensor.replaceAll("_", " ")}</option>)}</select></label> : <><label>Evidence source <select value={modeFilter} onChange={(event) => setModeFilter(event.target.value)}><option value="all">All sources</option>{dataModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}</select></label><label>Top k <select value={topKFilter} onChange={(event) => setTopKFilter(event.target.value)}><option value="all">All values</option>{topKValues.map((topK) => <option key={topK} value={String(topK)}>{topK}</option>)}</select></label></>}
        <span>{visibleRuns.length} of {data.run_count} runs</span>
      </div>

      <section className="panel experiment-dashboard-summary">
        <div className="experiment-summary-block">
          <div className="eyebrow">Final answers</div>
          <div className="experiment-simple-bars">{Object.entries(visibleAnswers).sort((a, b) => b[1] - a[1]).map(([answer, count]) => <div key={answer} className="experiment-simple-bar"><span>{answer}</span><div><i style={{ width: `${(count / maxAnswerCount) * 100}%`, background: colorFor(answer) }} /></div><strong>{count}</strong></div>)}</div>
        </div>
        <div className="experiment-summary-block">
          <div className="eyebrow">{isSensorExperiment ? "Sensor response" : "Retrieval comparison"}</div>
          {isSensorExperiment ? <div className="experiment-sensor-summary">{data.sensor_summaries.map((sensor) => <button type="button" key={sensor.sensor_name} className={sensorFilter === sensor.sensor_name ? "selected" : ""} onClick={() => setSensorFilter(sensorFilter === sensor.sensor_name ? "all" : sensor.sensor_name)}><span>{sensor.sensor_name.replaceAll("_", " ")}</span><strong>{sensor.transition_count ? `${sensor.transition_count} change${sensor.transition_count === 1 ? "" : "s"}` : "stable"}</strong><small>{sensor.run_count} runs</small></button>)}</div> : <div className="experiment-mode-summary">{data.mode_summaries.map((mode) => <div key={mode.data_mode}><span>{mode.data_mode}</span><strong style={{ color: colorFor(mode.dominant_answer) }}>{mode.dominant_answer}</strong><small>{mode.run_count} runs · {pct(mode.average_confidence)}</small></div>)}</div>}
        </div>
        <div className="experiment-summary-block experiment-summary-verdict">
          <div className="eyebrow">Result</div>
          <p><strong>{isSensorExperiment ? "Sensor effect:" : "Across evidence sources:"}</strong> {isSensorExperiment ? `${data.sensor_summaries.filter((item) => item.transition_count).length} of ${data.sensor_summaries.length} sensors changed the diagnosis` : answerVariesByMode ? "dominant answers differ" : "dominant answer is the same"}</p>
          <p><strong>Current selection:</strong> {Object.keys(visibleAnswers).length} distinct answer{Object.keys(visibleAnswers).length === 1 ? "" : "s"}</p>
          <p><strong>Review:</strong> {allNeedReview ? "all runs requested review" : "review decisions vary"}</p>
          <small>Confidence is a recorded system score, not a calibrated probability.</small>
        </div>
      </section>

      {isSensorExperiment && chartSensor ? <details className="panel experiment-sensor-chart-panel experiment-collapsible-panel">
        <summary><span><span className="eyebrow">Response curve</span><strong>{chartSensor.sensor_name.replaceAll("_", " ")} → final diagnosis</strong></span><small>{chartSensor.transition_count ? `${chartSensor.transition_count} diagnosis change${chartSensor.transition_count === 1 ? "" : "s"}` : "Stable across tested range"} · open chart</small></summary>
        {(() => {
          const points = [...chartSensor.points].sort((a, b) => a.value - b.value);
          const answers = [...new Set(points.map((point) => point.answer))];
          const min = Math.min(...points.map((point) => point.value));
          const max = Math.max(...points.map((point) => point.value));
          const left = 190, right = 870, top = 30, bottom = 210;
          const x = (value: number) => left + ((value - min) / Math.max(max - min, 1)) * (right - left);
          const y = (answer: string) => top + (answers.indexOf(answer) * (bottom - top)) / Math.max(answers.length - 1, 1);
          const path = points.map((point, index) => {
            const current = `${x(point.value)},${y(point.answer)}`;
            if (!index) return `M ${current}`;
            return `H ${x(point.value)} V ${y(point.answer)}`;
          }).join(" ");
          return <>
            <div className="experiment-chart-scroll-cue">Swipe chart to see the full tested range →</div>
            <div className="experiment-response-chart" role="img" aria-label={`${chartSensor.sensor_name} response chart. ${chartSensor.transition_count} diagnosis changes across ${points.length} runs.`}>
              <svg viewBox="0 0 900 250" preserveAspectRatio="xMidYMid meet">
                {answers.map((answer) => <g key={answer}><line x1={left} x2={right} y1={y(answer)} y2={y(answer)} className="response-grid-line"/><text x={left - 14} y={y(answer) + 4} textAnchor="end" className="response-y-label">{answer}</text></g>)}
                {chartSensor.transitions.map((transition) => { const markerX = (x(transition.from_value) + x(transition.to_value)) / 2; return <g key={`${transition.from_value}-${transition.to_value}`}><line x1={markerX} x2={markerX} y1={top - 12} y2={bottom + 8} className="response-transition-line"/><text x={markerX} y={top - 17} textAnchor="middle" className="response-transition-label">change</text></g>; })}
                <path d={path} className="response-step-line"/>
                {points.map((point) => <a key={point.run_id} href={`/runs/${point.run_id}`} aria-label={`Inspect ${chartSensor.sensor_name} ${point.value} ${chartSensor.sensor_unit}: ${point.answer}`}><circle cx={x(point.value)} cy={y(point.answer)} r="7" fill={colorFor(point.answer)} className="response-point"><title>{point.value} {chartSensor.sensor_unit}: {point.answer} · score {pct(point.confidence)}</title></circle><text x={x(point.value)} y={bottom + 26} textAnchor="middle" className="response-x-label">{point.value}</text></a>)}
                <text x={(left + right) / 2} y="247" textAnchor="middle" className="response-axis-title">{chartSensor.sensor_name.replaceAll("_", " ")} ({chartSensor.sensor_unit})</text>
              </svg>
            </div>
            <div className="experiment-chart-legend"><span><i className="chart-point-key"/>One run—click to inspect</span><span><i className="chart-change-key"/>Diagnosis transition</span><span>Recorded score appears on hover</span></div>
            {chartSensor.transitions.length ? <div className="experiment-transition-list">{chartSensor.transitions.map((transition) => {
              const before = points.find((point) => point.value === transition.from_value);
              const after = points.find((point) => point.value === transition.to_value);
              const ids = before && after ? `${before.run_id},${after.run_id}` : "";
              return <a key={`${transition.from_value}-${transition.to_value}`} href={ids ? `/compare?run_ids=${ids}` : "#"}><strong>{transition.from_value} → {transition.to_value} {chartSensor.sensor_unit}</strong><span><b style={{ color: colorFor(transition.from_answer) }}>{transition.from_answer}</b> → <b style={{ color: colorFor(transition.to_answer) }}>{transition.to_answer}</b></span><small>Compare traces at this change →</small></a>;
            })}</div> : <div className="experiment-stable-note"><strong>No diagnosis transition in the tested range.</strong><span>The final answer remained stable from {min} to {max} {chartSensor.sensor_unit}.</span></div>}
          </>;
        })()}
      </details> : isSensorExperiment ? <details className="panel experiment-sensor-chart-panel experiment-collapsible-panel">
        <summary><span><span className="eyebrow">Response overview</span><strong>All sensors → diagnosis changes</strong></span><small>{data.sensor_summaries.filter((sensor) => sensor.transition_count).length} sensitive · {data.sensor_summaries.filter((sensor) => !sensor.transition_count).length} stable · open overview</small></summary>
        <div className="experiment-all-sensor-chart" aria-label="Diagnosis changes by sensor">
          {data.sensor_summaries.map((sensor) => <button type="button" key={sensor.sensor_name} onClick={() => setSensorFilter(sensor.sensor_name)}>
            <span>{sensor.sensor_name.replaceAll("_", " ")}</span>
            <div><i style={{ width: `${sensor.transition_count ? Math.max(18, (sensor.transition_count / Math.max(...data.sensor_summaries.map((item) => item.transition_count), 1)) * 100) : 0}%` }}/></div>
            <strong>{sensor.transition_count ? sensor.transition_count : "Stable"}</strong>
            <small>{sensor.transition_count ? `change${sensor.transition_count === 1 ? "" : "s"}` : "no change"}</small>
          </button>)}
        </div>
        <p className="experiment-overview-note">Select a sensor to open its value-by-value response curve and compare traces at each transition.</p>
      </details> : null}

      <details className="panel experiment-run-browser"><summary><span><span className="eyebrow">Filtered traces</span><strong>Runs behind the summary</strong></span><small>{visibleRuns.length} runs · open to inspect</small></summary><div className="experiment-run-grid">{visibleRuns.map((run) => <a key={run.run_id} href={`/runs/${run.run_id}`}><strong>{isSensorExperiment ? `${run.sensor_name?.replaceAll("_", " ")} ${run.sensor_value} ${run.sensor_unit}` : `${run.data_mode} · top k ${run.top_k}`}</strong><span style={{ color: colorFor(run.answer) }}>{run.answer}</span><small>{run.review_decision.replaceAll("_", " ")} · score {pct(run.confidence)}</small></a>)}</div></details>

      <details className="panel experiment-compact-panel experiment-collapsible-panel">
        <summary><span><span className="eyebrow">Full experiment · {data.run_count} runs</span><strong>Where did the agent's decision change?</strong></span><small>First evidence divergence: step {(firstDivergence ?? 0) + 1} · open analysis</small></summary>
        <div className="experiment-divergence-chart" aria-label="Changed runs at each execution step">
          {data.step_divergence.map((item) => { const ratio = item.run_count ? item.changed_runs / item.run_count : 0; const marker = item.step_index === firstDivergence ? "1" : item.step_index === firstDiagnosisChange ? "2" : null; return <button key={item.step_index} onClick={() => setSelectedStep(item.step_index)} className={`${selectedStep === item.step_index ? "selected" : ""} ${item.answer_linked ? "answer-linked" : ""} ${marker ? "milestone" : ""}`} title={`Step ${item.step_index + 1}: ${item.changed_runs}/${item.run_count} meaningfully differ, ${item.distinct_variants} variants, ${pct(item.answer_link_score)} answer separation`}><span className="experiment-divergence-value">{item.changed_runs}{marker ? <sup>{marker}</sup> : null}</span><div><i style={{ height: `${Math.max(3, ratio * 100)}%` }} /></div><b>{item.step_index + 1}</b></button>; })}
        </div>
        <div className="experiment-milestones"><span><b>1</b> First evidence divergence · Step {(firstDivergence ?? 0) + 1}</span><span><b>2</b> First diagnosis change · Step {(firstDiagnosisChange ?? 0) + 1}</span></div>
        {step ? <div className="experiment-step-variants"><div className="experiment-selected-step"><strong>Step {step.step_index + 1}: {shortStage(step.stage)}</strong><p>{STAGE_HELP[step.stage] ?? "Runs this part of the agent workflow."}</p><small>Action: {step.action}</small><span>{step.changed_runs} different decisions · {step.distinct_variants} variants</span><em className={step.answer_linked ? "strong" : ""}>{step.answer_linked ? `${pct(step.answer_link_score)} answer separation in this experiment` : "No additional answer separation"}</em>{step.answer_linked ? <small>Association, not proof of causation</small> : null}{step.raw_distinct_variants > step.distinct_variants ? <small>{step.raw_distinct_variants} raw variants simplified</small> : null}</div><div className="experiment-step-compare">{data.representative_traces.map((trace) => { const traceStep = trace.steps.find((item) => item.step_index === selectedStep); return <div key={trace.run_id}><header><strong>{trace.configuration_label}</strong><span style={{ color: colorFor(trace.answer) }}>Final: {trace.answer}</span></header><p title={traceStep?.summary ?? "No step recorded"}>{traceStep?.summary ?? "No step recorded"}</p><small>{traceStep?.action ?? "Unknown action"}</small></div>; })}</div></div> : null}
        <div className="experiment-causal-inline"><strong>Recorded sequence:</strong> {data.step_divergence.filter((item) => ["initial_rag", "numerical_analysis", "verification", "final_outcome"].includes(item.stage)).map((item) => shortStage(item.stage)).join(" → ")}. The chart shows association, not proof of cause.</div>
      </details>

      <details className="panel experiment-compact-panel experiment-collapsible-panel">
        <summary><span><span className="eyebrow">Step comparison</span><strong>Representative execution ribbons</strong></span><small>{isSensorExperiment ? "One run per distinct answer" : "Three retrieval configurations"} · open traces</small></summary>
        <div className="experiment-ribbon-legend">{data.step_divergence.map((item) => <span key={item.step_index}>{item.step_index + 1}<small>{shortStage(item.stage)}</small></span>)}</div>
        {data.representative_traces.map((trace) => <div className="experiment-ribbon-row" key={trace.run_id}><div className="experiment-ribbon-label"><strong>{trace.configuration_label}</strong><span style={{ color: colorFor(trace.answer) }}>{trace.answer}</span><small>{pct(trace.confidence)}</small></div><div className="experiment-ribbon">{trace.steps.map((traceStep) => <button key={traceStep.step_index} onClick={() => setSelectedStep(traceStep.step_index)} className={selectedStep === traceStep.step_index ? "selected" : ""} style={{ background: STAGE_COLORS[traceStep.stage] ?? "#64748b" }} title={`Step ${traceStep.step_index + 1}: ${traceStep.summary}`}>{traceStep.step_index + 1}</button>)}</div><a href={`/runs/${trace.run_id}`}>Inspect</a></div>)}
      </details>
    </main>
  );
}
