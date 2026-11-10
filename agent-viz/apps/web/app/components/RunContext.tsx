import type { RunDetail } from "../../lib/types";

function object(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try { return object(JSON.parse(value)); } catch { return {}; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function label(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.replaceAll("_", " ") : null;
}

export function runContext(run: RunDetail) {
  const metadata = object(run.metadata);
  const configuration = object(metadata.configuration);
  return {
    prediction: label(metadata.predicted_label) ?? label(run.task_id),
    reference: label(run.reference_label) ?? label(metadata.reference_label),
    assessment: label(run.answer_assessment) ?? label(metadata.answer_assessment),
    dataMode: label(configuration.data_mode),
    topK: typeof configuration.top_k === "number" ? configuration.top_k : null,
    dataset: label(run.dataset_name),
    runType: label(run.run_type),
    source: label(run.source),
    confidence: run.confidence ?? (typeof metadata.confidence === "number" ? metadata.confidence : null),
  };
}

export default function RunContext({ run, compact = false }: { run: RunDetail; compact?: boolean }) {
  const context = runContext(run);
  return <div className={`run-context${compact ? " run-context-compact" : ""}`}>
    <strong className="run-context-scenario" title={run.scenario ?? undefined}>{run.scenario ?? run.task_id ?? "Scenario not recorded"}</strong>
    <span className="run-context-result"><b>{run.outcome === "fail" ? "×" : run.outcome === "success" ? "✓" : "?"} {run.outcome}</b>{context.prediction ? <span>Answer: {context.prediction}</span> : null}</span>
    <span className="run-context-metadata">{[
      context.dataMode ? `${context.dataMode} data` : null,
      context.topK !== null ? `top k ${context.topK}` : null,
      !context.dataMode ? context.runType : null,
      context.confidence !== null ? `${Math.round(context.confidence * 100)}% confidence` : null,
      context.source,
      `${run.num_steps} steps`,
      `${run.distinct_agents} agents`,
    ].filter(Boolean).join(" · ")}</span>
    {context.reference ? <span className="run-context-reference">Reference: {context.reference}</span> : null}
    {context.assessment && context.assessment !== "not evaluated" ? <span className="run-context-reference">Assessment: {context.assessment}</span> : null}
    {!compact && context.dataset ? <span className="run-context-reference">Dataset: {context.dataset}</span> : null}
  </div>;
}
