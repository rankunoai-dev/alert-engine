import type { FindingDTO } from "@/core/runs";
import { decisionFor, type DecisionDTO } from "@/core/triage";
import { SEVERITY_LABEL, isAlerting, type FindingColumn, type FindingTypeMeta, type Severity } from "@/engines/types";
import { StatusBadge } from "./StatusBadge";
import { TriageButtons, type CurrentDecision } from "./TriageButtons";

/**
 * Engine-agnostic findings table. Alarming findings (Critical / High / Medium)
 * come first; Low ("info") findings are folded into a "Not alarming" section.
 * With `triage`, each row gets Approve site / Ignore / Confirm threat.
 */
interface Props {
  findings: FindingDTO[];
  findingTypes: Record<string, FindingTypeMeta>;
  columns: FindingColumn[];
  triage?: { monitorId: string; hasPassword: boolean; decisions: DecisionDTO[] };
}

function currentDecision(f: FindingDTO, decisions: DecisionDTO[]): CurrentDecision | undefined {
  const d = decisionFor(f, decisions);
  if (!d) return undefined;
  const row =
    decisions.find((x) => x.scope === "finding" && x.key === f.fingerprint) ??
    decisions.find((x) => x.scope === "group" && x.key === f.groupKey);
  return row ? { id: row.id, decision: row.decision, scope: row.scope } : undefined;
}

function Rows({ findings, start, ...props }: Props & { start: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
          <tr>
            <th className="py-2 pr-3">#</th>
            <th className="py-2 pr-3">Result</th>
            <th className="py-2 pr-3">Severity</th>
            <th className="py-2 pr-3">Type</th>
            <th className="py-2 pr-3">Status</th>
            {props.columns.map((c) => (
              <th key={c.key} className="py-2 pr-3">
                {c.label}
              </th>
            ))}
            {props.triage && <th className="py-2 pr-3">Your call</th>}
          </tr>
        </thead>
        <tbody>
          {findings.map((f, i) => (
            <tr key={f.id} className="border-b border-gray-100 align-top">
              <td className="py-2 pr-3 text-gray-500">{start + i + 1}</td>
              <td className="max-w-md py-2 pr-3">
                <div className="font-medium">{f.title}</div>
                {f.url && (
                  <a href={f.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-xs text-blue-700 hover:underline">
                    {f.url}
                  </a>
                )}
                {typeof f.data.snippet === "string" && f.data.snippet && <p className="mt-1 line-clamp-2 text-xs text-gray-500">{f.data.snippet}</p>}
              </td>
              <td className="py-2 pr-3">
                <StatusBadge status={f.severity} label={SEVERITY_LABEL[f.severity as Severity] ?? f.severity} />
              </td>
              <td className="py-2 pr-3 text-xs text-gray-700">{props.findingTypes[f.findingType]?.label ?? f.findingType}</td>
              <td className="py-2 pr-3">
                <StatusBadge status={f.isNew ? "new" : "recurring"} label={f.isNew ? "New" : "Recurring"} />
              </td>
              {props.columns.map((c) => (
                <td key={c.key} className="max-w-xs py-2 pr-3 text-gray-700">
                  {String(f.data[c.key] ?? "")}
                </td>
              ))}
              {props.triage && (
                <td className="py-2 pr-3">
                  <TriageButtons
                    monitorId={props.triage.monitorId}
                    hasPassword={props.triage.hasPassword}
                    fingerprint={f.fingerprint}
                    groupKey={f.groupKey}
                    title={f.title}
                    url={f.url}
                    current={currentDecision(f, props.triage.decisions)}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FindingsTable(props: Props) {
  if (props.findings.length === 0) {
    return <p className="text-sm text-gray-500">No findings in this run.</p>;
  }
  const alerting = props.findings.filter(isAlerting);
  const low = props.findings.filter((f) => !isAlerting(f));
  return (
    <div className="space-y-4">
      {alerting.length ? (
        <Rows {...props} findings={alerting} start={0} />
      ) : (
        <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">Nothing alarming in this run.</p>
      )}
      {low.length > 0 && (
        <details className="rounded-md border border-gray-200">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm text-gray-700">
            Not alarming ({low.length}): checked and judged low-risk, never emailed as an alert
          </summary>
          <div className="border-t border-gray-100 p-3">
            <Rows {...props} findings={low} start={alerting.length} />
          </div>
        </details>
      )}
    </div>
  );
}
