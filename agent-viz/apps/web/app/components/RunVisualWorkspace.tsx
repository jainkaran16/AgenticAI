"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { buildMoments } from "../../lib/comparison";
import type { CompareMode } from "../../lib/comparison";
import type { RunDetail, StepRow } from "../../lib/types";
import MomentCard from "./MomentCard";
import EvidenceDetails from "./EvidenceDetails";
import RunContext from "./RunContext";

export default function RunVisualWorkspace({ run, steps }: { run: RunDetail; steps: StepRow[] }) {
  const [mode, setMode] = useState<CompareMode>("agent");
  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const moments = useMemo(() => buildMoments(run.run_id, steps, mode), [run.run_id, steps, mode]);
  const index = Math.max(0, moments.findIndex((moment) => selectedStep !== null && moment.steps.some((step) => step.step_idx === selectedStep)));
  const selected = moments[index] ?? null;
  useEffect(() => {
    trackRef.current?.scrollTo({ left: Math.max(0, index * 224 - 112), behavior: "smooth" });
  }, [mode, index]);
  const choose = (indexToSelect: number) => { setSelectedStep(moments[indexToSelect]?.start ?? null); trackRef.current?.scrollTo({ left: Math.max(0, indexToSelect * 224 - 112), behavior: "smooth" }); };
  const firstError = moments.findIndex((moment) => moment.state === "error");

  return <section className="run-visual-workspace" aria-label="Interactive run overview">
    <div className="run-visual-head"><div><span className="section-kicker">Run at a glance</span><h2>Who acted, and where?</h2><p>{run.scenario ?? run.task_id ?? "Choose an agent or step to read the recorded result."}</p></div><div className="compare-mode-switch" role="group" aria-label="Run visualization mode"><button aria-pressed={mode === "agent"} onClick={() => setMode("agent")}>Agent mode</button><button aria-pressed={mode === "step"} onClick={() => setMode("step")}>Step mode</button></div></div>
    <div className="run-visual-layout"><div className="run-visual-main">
      <div className="run-visual-summary"><span><strong>{run.outcome}</strong> execution</span><span><strong>{run.answer_assessment?.replaceAll("_", " ") ?? "not evaluated"}</strong> answer</span><span><strong>{run.distinct_agents}</strong> agents</span><span><strong>{run.error_steps}</strong> error steps</span><span><strong>{run.source?.replaceAll("_", " ") ?? "unknown"}</strong> source</span></div>
      <RunContext run={run} />
      <div className="run-visual-map" aria-label="All moments in this run">{moments.map((moment, momentIndex) => <button key={moment.id} aria-label={`Moment ${momentIndex + 1}: ${moment.agent}, ${moment.state}`} aria-pressed={index === momentIndex} className={`run-visual-map-item compare-type-${moment.type} run-visual-${moment.state}`} onClick={() => choose(momentIndex)} title={`${moment.agent}: ${moment.label}`} />)}</div>
      <div className="run-visual-navigation"><span>{mode === "agent" ? `${moments.length} agent visits` : `${moments.length} recorded steps`} · Scroll the cards sideways to browse</span>{firstError >= 0 ? <button onClick={() => choose(firstError)}>Jump to first error</button> : null}</div>
      <div className="run-visual-cards" ref={trackRef}>{moments.map((moment, momentIndex) => <MomentCard key={moment.id} moment={moment} mode={mode} selected={selected?.id === moment.id} onClick={() => choose(momentIndex)} />)}</div>
    </div>
    <aside className="run-visual-inspector" aria-live="polite">{selected ? <><div className="section-kicker">Selected {mode === "agent" ? "agent visit" : "step"}</div><h3>{mode === "agent" ? selected.agent : `Step ${selected.start + 1}`}</h3><div className="run-visual-inspector-chips"><span>{selected.type.replaceAll("_", " ")}</span><span>{selected.state}</span><span>recorded #{selected.start}{selected.end !== selected.start ? `–${selected.end}` : ""}</span></div><EvidenceDetails moment={selected} /><p>{selected.summary}</p>{selected.tools.length ? <div className="subtle">Tools: {selected.tools.join(", ")}</div> : null}<details><summary>Raw steps and tool payloads</summary>{selected.steps.map((step) => <article key={step.step_idx}><strong>Step {step.step_idx + 1} · {step.display_step_type}</strong><p>{step.text || "No text recorded"}</p>{step.tool_input ? <pre>{typeof step.tool_input === "string" ? step.tool_input : JSON.stringify(step.tool_input, null, 2)}</pre> : null}{step.tool_output ? <pre>{typeof step.tool_output === "string" ? step.tool_output : JSON.stringify(step.tool_output, null, 2)}</pre> : null}{step.source_details && Object.keys(step.source_details).length ? <details><summary>Evidence records and source details</summary><pre>{JSON.stringify(step.source_details, null, 2)}</pre></details> : null}</article>)}</details></> : <p>No trace steps recorded.</p>}</aside></div>
  </section>;
}
