"use client";

import type { RunDetail, StepRow } from "../../lib/types";

const COLORS = ["#0f766e", "#2563eb", "#c2410c", "#7c3aed", "#be185d", "#0369a1", "#854d0e", "#4d7c0f"];

export default function ComparisonGraph({ bundles, onSelectRun }: {
  bundles: Array<{ run: RunDetail; steps: StepRow[] }>;
  onSelectRun: (runId: string) => void;
}) {
  const errorCounts = bundles.map(({ steps }) => steps.filter((step) => step.error_flag).length);
  const maxErrors = Math.max(1, ...errorCounts);
  const points = (steps: StepRow[]) => {
    if (!steps.length) return "48,164 590,164";
    let errors = 0;
    return steps.map((step, index) => {
      if (step.error_flag) errors += 1;
      return `${48 + 542 * index / Math.max(steps.length - 1, 1)},${164 - 126 * errors / maxErrors}`;
    }).join(" ");
  };

  return <section className="compare-graph panel" aria-label="Comparison graphs">
    <div className="compare-graph-head"><div><span className="section-kicker">Comparison graphs</span><h2>Step mix and error growth</h2></div><p>Lines show when errors accumulated. Colored strips show each run’s recorded step types. Select a run to find its row.</p></div>
    <div className="compare-graph-layout"><div className="compare-graph-plot"><div className="compare-graph-range">{errorCounts.some(Boolean) ? `0 to ${maxErrors} recorded errors` : "No recorded error steps in these runs"}</div><svg viewBox="0 0 640 170" role="img" aria-label="Cumulative error count by percentage of run completed">
      {[0, .25, .5, .75, 1].map((fraction) => <line key={fraction} x1={48 + 542 * fraction} x2={48 + 542 * fraction} y1="26" y2="164" className="compare-graph-grid" />)}
      {[0, maxErrors].map((value) => <line key={value} x1="48" x2="590" y1={164 - 126 * value / maxErrors} y2={164 - 126 * value / maxErrors} className="compare-graph-grid" />)}
      {bundles.map(({ run, steps }, index) => <polyline key={run.run_id} points={points(steps)} fill="none" stroke={COLORS[index % COLORS.length]} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><title>{`Run ${index + 1}: ${steps.filter((step) => step.error_flag).length} error steps`}</title></polyline>)}
    </svg><div className="compare-graph-axis-labels"><span>Start</span><span>25%</span><span>50%</span><span>75%</span><span>End</span></div></div><div className="compare-graph-runs">{bundles.map(({ run, steps }, index) => <button key={run.run_id} onClick={() => onSelectRun(run.run_id)}><span className="compare-graph-run-name"><i style={{ background: COLORS[index % COLORS.length] }} /><strong>Run {index + 1}</strong><small>{steps.filter((step) => step.error_flag).length} errors</small></span><span className="compare-graph-stepmix" aria-label={`Run ${index + 1} step types`}>{steps.map((step) => <i key={step.step_idx} className={`compare-type-${step.display_step_type}`} title={`Step ${step.step_idx + 1}: ${step.display_step_type.replaceAll("_", " ")}`} />)}</span></button>)}</div></div>
    <p className="compare-graph-note">An error step and an incorrect final answer are different measures.</p>
  </section>;
}
