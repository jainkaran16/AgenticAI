"use client";

import type { CompareMode, Moment, MomentDifference } from "../../lib/comparison";

const typeName = (value: string) => value.replaceAll("_", " ");

function keyResult(moment: Moment): string {
  const candidates = [...moment.steps].reverse();
  const validation = candidates.find((step) => /['"]?total_claims['"]?\s*:/.test(step.text ?? ""))?.text ?? "";
  if (validation) {
    const count = (key: string) => validation.match(new RegExp(`["']?${key}["']?\\s*:\\s*(\\d+)`))?.[1];
    return `${count("SUPPORTED") ?? "0"} supported · ${count("DERIVED") ?? "0"} derived · ${count("UNSUPPORTED") ?? "0"} unsupported`;
  }
  const concise = candidates.find((step) => {
    const value = step.text?.trim() ?? "";
    return value.length > 0 && value.length <= 90 && !/^Tool call /i.test(value);
  });
  if (concise?.text) return concise.text.trim();
  const scored = moment.steps.find((step) => step.inferred_intent === "score_hypotheses");
  if (scored?.text) return `Top candidate: ${scored.text.split(",")[0].trim()}`;
  const first = candidates.find((step) => step.text?.trim() && !/^Tool call /i.test(step.text.trim()));
  if (!first?.text) return "No result text recorded";
  const compact = first.text.replace(/\s+/g, " ").trim();
  const diagnosis = compact.match(/^Most likely ([^\[]+?)(?:\s*\[|,|;|\.)/i);
  if (diagnosis) {
    const alternative = compact.match(/but ([^,(]+) remains plausible/i);
    return `Most likely ${diagnosis[1].trim()}${alternative ? ` · ${alternative[1].trim()} also plausible` : ""}`;
  }
  const sentence = compact.split(/(?<=[.!?])\s/)[0];
  return sentence.length > 110 ? `${sentence.slice(0, 107)}…` : sentence;
}

export default function MomentCard({ moment, mode, selected, difference, variant, onClick }: {
  moment: Moment;
  mode: CompareMode;
  selected: boolean;
  difference?: MomentDifference;
  variant?: boolean;
  onClick: () => void;
}) {
  const retries = Math.max(0, ...moment.steps.map((step) => step.agent_id ? (step.retry_count ?? 0) : 0));
  const result = keyResult(moment);
  return <button type="button" className={`moment-card moment-card-${mode} compare-type-${moment.type} moment-card-${moment.state}${variant ? " moment-card-variant" : ""}`} aria-pressed={selected} aria-label={`${mode === "step" ? `Step ${moment.start + 1}, ` : ""}${moment.agent}, ${moment.label}, ${result}, ${moment.state}`} onClick={onClick}>
    {mode === "agent" ? <>
      <span className="moment-card-heading"><span className="moment-card-avatar" aria-hidden="true">{moment.agent.split(/\s+/).slice(0, 2).map((part) => part[0]).join("")}</span><span><strong>{moment.agent}</strong><small>{moment.start === moment.end ? `1 step · #${moment.start}` : `${moment.steps.length} steps · #${moment.start}–${moment.end}`}</small></span></span>
      <span className="moment-card-stepmix" aria-label={`Activity types: ${moment.steps.map((step) => typeName(step.display_step_type)).join(", ")}`}>{moment.steps.map((step) => <i key={step.step_idx} className={`compare-type-${step.display_step_type}`} title={`Step ${step.step_idx + 1}: ${typeName(step.display_step_type)}`} />)}</span>
    </> : <span className="moment-card-heading moment-card-step-heading"><span className="moment-card-number">{moment.start + 1}</span><span><strong>Step {moment.start + 1}</strong><small>{typeName(moment.type)} · {moment.agent}</small></span></span>}
    <span className="moment-card-work"><small>{mode === "agent" ? "Agent action" : "Step action"}</small><strong>{moment.label}</strong></span>
    <span className="moment-card-result"><small>{moment.steps.some((step) => step.inferred_intent === "score_hypotheses") ? "Leading result" : "Recorded result"}</small><span>{result}</span></span>
    <span className="moment-card-footer"><span className={`moment-card-state moment-card-state-${moment.state}`}>{moment.state === "error" ? "× Error" : moment.state === "warning" ? "! Review" : "✓ Done"}</span>{moment.tools.length ? <span>{moment.tools.join(", ")}</span> : null}{retries ? <span>↻ {retries} retry</span> : null}{variant && difference && difference !== "same" ? <span className="moment-card-delta">Δ different</span> : null}</span>
  </button>;
}
