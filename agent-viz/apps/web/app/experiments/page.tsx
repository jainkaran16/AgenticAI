"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchExperiments } from "../../lib/api";
import type { ExperimentListItem } from "../../lib/types";

function factorSummary(item: ExperimentListItem) {
  if (item.experiment_type === "sensor_sensitivity") return `${Object.keys(item.factors).length} sensor sweeps`;
  return Object.entries(item.factors).map(([name, values]) => `${name}: ${Array.isArray(values) ? values.length : 1} values`).join(" · ");
}

export default function ExperimentsPage() {
  const [items, setItems] = useState<ExperimentListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { fetchExperiments().then((result) => setItems(result.items)).catch((reason) => setError(reason instanceof Error ? reason.message : "Failed to load experiments")); }, []);

  return <main className="container experiments-index">
    <header className="compact-page-head"><div><div className="eyebrow">Controlled studies</div><h1>Experiments</h1><p>See which input or system change altered the agents&apos; evidence, reasoning and final answer.</p></div></header>
    {error ? <section className="panel section-card"><strong>{error}</strong></section> : null}
    {!error && !items.length ? <section className="panel section-card">Loading experiments…</section> : null}
    <section className="experiment-index-grid">
      {items.map((item) => <Link className="panel experiment-index-card" href={`/experiments/${item.experiment_id}`} key={item.experiment_id}>
        <div><span className="eyebrow">{item.experiment_type === "sensor_sensitivity" ? "Input sensitivity" : "Retrieval sensitivity"}</span><strong>{item.description}</strong></div>
        <dl><div><dt>Runs</dt><dd>{item.run_count}</dd></div><div><dt>Changed</dt><dd>{factorSummary(item)}</dd></div></dl>
        <span>Open analysis →</span>
      </Link>)}
    </section>
  </main>;
}
