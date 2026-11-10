import type { StepRow } from "./types";

export type CompareMode = "agent" | "step";
export type CompareFilter = "all" | "differences" | "errors";
export type MomentState = "success" | "warning" | "error";
export type MomentDifference = "same" | "changed" | "missing" | "uncertain";

export interface Moment {
  id: string;
  runId: string;
  agent: string;
  type: StepRow["display_step_type"];
  start: number;
  end: number;
  label: string;
  summary: string;
  state: MomentState;
  pass: string;
  evidence: string[];
  evidenceDetails: Array<{ id: string; label: string | null; source: string | null }>;
  tools: string[];
  steps: StepRow[];
}

export interface AlignedColumn {
  id: string;
  cells: Record<string, Moment>;
  difference: MomentDifference;
  differenceFields: string[];
  hasError: boolean;
  label: string;
}

export function readableAgent(step: StepRow): string {
  const raw = step.agent_id?.trim() || (step.tool_name ? `tool: ${step.tool_name}` : step.event_type?.startsWith("assistant") ? "Assistant" : step.event_type === "user_message" ? "User" : "System");
  return raw.replaceAll("_", " ").replace(/\b\w/g, (part) => part.toUpperCase());
}

function momentState(steps: StepRow[]): MomentState {
  if (steps.some((step) => step.error_flag || /^(error|failed|failure|timeout)$/i.test(step.status ?? ""))) return "error";
  if (steps.some((step) => /warning|review|conflict|ambiguit|insufficient/i.test(`${step.status ?? ""} ${step.inferred_intent ?? ""} ${step.evidence_summary ?? ""}`))) return "warning";
  return "success";
}

function compactText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function activityLabel(step: StepRow, tools: string[]): string {
  const intent = step.inferred_intent?.trim() ?? "";
  const names: Record<string, string> = {
    prepare_query: "Prepare the case",
    multi_stage_retrieval: "Retrieve evidence",
    score_hypotheses: "Rank possible causes",
    assess_evidence_sufficiency: "Check evidence strength",
    hypothesis_targeted_retrieval: "Find targeted evidence",
    validate_final_claims: "Validate final claims",
    REQUIRES_HUMAN_REVIEW: "Request human review",
    final_outcome: "Record final answer",
  };
  if (names[intent]) return names[intent];
  if (/\.analyze\s*\(pass\s*\d+\)/i.test(intent)) return `Analyze evidence · ${intent.match(/pass\s*\d+/i)?.[0] ?? ""}`;
  if (tools[0]) return tools[0].replaceAll("_", " ").replace(/\b\w/g, (part) => part.toUpperCase());
  if (step.event_type === "user_message") return "Input request";
  if (step.event_type === "assistant_message") return "Write answer";
  return intent.replaceAll("_", " ") || step.display_step_type.replaceAll("_", " ");
}

function evidenceDetailsForSteps(steps: StepRow[]): Map<string, { id: string; label: string | null; source: string | null }> {
  const evidenceDetails = new Map<string, { id: string; label: string | null; source: string | null }>();
  for (const step of steps) {
    const records = step.source_details?.evidence;
    if (!Array.isArray(records)) continue;
    for (const record of records) {
      if (!record || typeof record !== "object") continue;
      const item = record as Record<string, unknown>;
      const id = typeof item.evidence_id === "string" ? item.evidence_id : null;
      if (!id) continue;
      evidenceDetails.set(id, { id, label: typeof item.label === "string" ? item.label : null, source: typeof item.source_type === "string" ? item.source_type : null });
    }
  }
  return evidenceDetails;
}

function makeMoment(runId: string, steps: StepRow[], index: number): Moment {
  const first = steps[0];
  const last = steps[steps.length - 1];
  const summary = steps.map((step) => compactText(step.text ?? "")).filter(Boolean).join(" · ");
  const evidence = [...new Set(steps.flatMap((step) => [...`${step.evidence_summary ?? ""} ${step.text ?? ""}`.matchAll(/\b(?:EV|D)-\d+\b/g)].map((match) => match[0])))];
  const evidenceDetails = evidenceDetailsForSteps(steps);
  const tools = [...new Set(steps.map((step) => step.tool_name).filter((value): value is string => Boolean(value)))];
  return {
    id: `${runId}:${first.step_idx}:${index}`,
    runId,
    agent: readableAgent(first),
    type: steps.find((step) => step.display_step_type === "tool_call")?.display_step_type ?? first.display_step_type,
    start: first.step_idx,
    end: last.step_idx,
    label: activityLabel(first, tools),
    summary: summary || "No text recorded",
    state: momentState(steps),
    pass: first.inferred_intent?.match(/pass\s+\d+/i)?.[0] ?? (first.retry_count ? `retry ${first.retry_count}` : ""),
    evidence,
    evidenceDetails: [...evidenceDetails.values()],
    tools,
    steps,
  };
}

export function buildMoments(runId: string, steps: StepRow[], mode: CompareMode): Moment[] {
  const fullEvidence = evidenceDetailsForSteps(steps);
  const enrich = (moment: Moment): Moment => ({ ...moment, evidenceDetails: moment.evidence.map((id) => fullEvidence.get(id)).filter((item): item is NonNullable<typeof item> => Boolean(item)) });
  if (mode === "step") return steps.map((step, index) => enrich(makeMoment(runId, [step], index)));
  const groups: StepRow[][] = [];
  for (const step of steps) {
    const last = groups.at(-1);
    const previous = last?.at(-1);
    const sameAgent = previous && readableAgent(previous) === readableAgent(step);
    const samePass = previous?.inferred_intent?.match(/pass\s+\d+/i)?.[0] === step.inferred_intent?.match(/pass\s+\d+/i)?.[0];
    const newTool = step.event_type === "tool_call" && last?.some((item) => item.event_type === "tool_call");
    if (last && sameAgent && samePass && !newTool) last.push(step);
    else groups.push([step]);
  }
  return groups.map((group, index) => enrich(makeMoment(runId, group, index)));
}

function signature(moment: Moment, mode: CompareMode): string {
  const agent = moment.agent.toLowerCase();
  if (mode === "agent") return `${agent}|${moment.tools[0]?.toLowerCase() ?? ""}|${moment.pass.toLowerCase()}`;
  return `${agent}|${moment.type}|${moment.tools[0]?.toLowerCase() ?? ""}|${moment.steps[0].event_type ?? ""}`;
}

function comparable(moment: Moment) {
  return {
    agent: moment.agent,
    activity: moment.type,
    action: moment.label,
    result: moment.steps.map((step) => step.text?.trim() ?? ""),
    status: moment.steps.map((step) => [step.status, step.error_flag, step.error_type]),
    evidence: [moment.evidenceDetails, ...moment.steps.map((step) => [step.evidence_summary, step.source_details ?? null])],
    tool: moment.steps.map((step) => [step.tool_name, step.tool_input, step.tool_output]),
    retry: moment.steps.map((step) => step.agent_id ? (step.retry_count ?? 0) : null),
    steps: moment.steps.length,
  };
}

export function momentFingerprint(moment: Moment): string {
  return JSON.stringify(comparable(moment));
}

function differenceFields(column: AlignedColumn, runIds: string[]): string[] {
  const moments = runIds.map((id) => column.cells[id]).filter(Boolean);
  const fields = moments.length !== runIds.length ? ["Missing activity"] : [];
  if (moments.length < 2) return fields;
  const entries = moments.map(comparable);
  for (const key of Object.keys(entries[0]) as Array<keyof ReturnType<typeof comparable>>) {
    if (new Set(entries.map((entry) => JSON.stringify(entry[key]))).size > 1) {
      fields.push(({ agent: "Agent", activity: "Activity type", action: "Action", result: "Result text", status: "Status", evidence: "Evidence", tool: "Tool input/output", retry: "Retry", steps: "Step count" })[key]);
    }
  }
  return fields;
}

export function isVariantInColumn(column: AlignedColumn, runId: string): boolean {
  const moment = column.cells[runId];
  if (!moment || column.difference === "same") return false;
  const fingerprints = Object.values(column.cells).map(momentFingerprint);
  const counts = new Map<string, number>();
  for (const fingerprint of fingerprints) counts.set(fingerprint, (counts.get(fingerprint) ?? 0) + 1);
  const mostCommon = Math.max(...counts.values());
  return (counts.get(momentFingerprint(moment)) ?? 0) < mostCommon || counts.size === fingerprints.length;
}

/** Progressive, bounded-lookahead alignment keeps every event and preserves each run's order. */
export function alignMoments(rows: Array<{ runId: string; moments: Moment[] }>, mode: CompareMode): AlignedColumn[] {
  if (!rows.length) return [];
  if (mode === "step") {
    const indexes = [...new Set(rows.flatMap((row) => row.moments.map((moment) => moment.start)))].sort((a, b) => a - b);
    const runIds = rows.map((row) => row.runId);
    return indexes.map((index) => {
      const cells = Object.fromEntries(rows.flatMap((row) => {
        const moment = row.moments.find((item) => item.start === index);
        return moment ? [[row.runId, moment]] : [];
      }));
      const base: AlignedColumn = { id: `step-${index}`, cells, difference: "same", differenceFields: [], hasError: false, label: `Step ${index + 1}` };
      const fields = differenceFields(base, runIds);
      return { ...base, difference: fields.length ? (fields.includes("Missing activity") ? "missing" : "changed") : "same", differenceFields: fields, hasError: Object.values(cells).some((moment) => moment.state === "error") };
    });
  }
  const columns: AlignedColumn[] = rows[0].moments.map((moment, index) => ({
    id: `c-${index}-${moment.id}`, cells: { [rows[0].runId]: moment }, difference: "same", differenceFields: [], hasError: false, label: moment.agent,
  }));
  for (const row of rows.slice(1)) {
    let cursor = 0;
    for (let itemIndex = 0; itemIndex < row.moments.length; itemIndex += 1) {
      const moment = row.moments[itemIndex];
      const key = signature(moment, mode);
      const windowEnd = Math.min(columns.length, cursor + 9);
      let target = -1;
      for (let index = cursor; index < windowEnd; index += 1) {
        if (Object.values(columns[index].cells).some((cell) => signature(cell, mode) === key)) { target = index; break; }
      }
      if (target >= 0) {
        columns[target].cells[row.runId] = moment;
        cursor = target + 1;
      } else {
        const nextKeys = new Set(row.moments.slice(itemIndex + 1, itemIndex + 9).map((item) => signature(item, mode)));
        const currentKeys = cursor < columns.length ? Object.values(columns[cursor].cells).map((cell) => signature(cell, mode)) : [];
        if (cursor < columns.length && !currentKeys.some((candidate) => nextKeys.has(candidate))) {
          columns[cursor].cells[row.runId] = moment;
          cursor += 1;
        } else {
          columns.splice(cursor, 0, { id: `c-${columns.length}-${moment.id}`, cells: { [row.runId]: moment }, difference: "same", differenceFields: [], hasError: false, label: moment.agent });
          cursor += 1;
        }
      }
    }
  }
  const runIds = rows.map((row) => row.runId);
  return columns.map((column, index) => {
    const fields = differenceFields(column, runIds);
    return { ...column, id: `${index}:${column.id}`, difference: fields.length ? (fields.includes("Missing activity") ? "missing" : "changed") : "same", differenceFields: fields, hasError: Object.values(column.cells).some((moment) => moment.state === "error"), label: Object.values(column.cells)[0]?.agent ?? `Moment ${index + 1}` };
  });
}
