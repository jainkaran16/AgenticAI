import type { Moment } from "../../lib/comparison";

export default function EvidenceDetails({ moment }: { moment: Moment }) {
  return <div className="evidence-details">
    <strong>Evidence used <span>{moment.evidence.length}</span></strong>
    {moment.evidence.length ? <div className="evidence-details-list">{moment.evidence.map((id) => {
      const detail = moment.evidenceDetails.find((item) => item.id === id);
      return <div key={id} className="evidence-details-item"><b>{id}</b>{detail?.label ? <span>{detail.label}</span> : null}{detail?.source ? <em>{detail.source.replaceAll("_", " ")}</em> : null}</div>;
    })}</div> : <small>No evidence IDs recorded for this activity.</small>}
  </div>;
}
