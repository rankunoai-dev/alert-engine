import Link from "next/link";
import type { RunDTO } from "@/core/runs";
import { formatDateTime, formatDuration } from "./format";
import { StatusBadge } from "./StatusBadge";

export function RunsTable(props: { runs: RunDTO[]; monitorNames?: Record<string, string>; selectedRunId?: string; timezone?: string }) {
  if (props.runs.length === 0) return <p className="text-sm text-gray-500">No runs yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
          <tr>
            <th className="py-2 pr-3">Started</th>
            {props.monitorNames && <th className="py-2 pr-3">Monitor</th>}
            <th className="py-2 pr-3">Status</th>
            <th className="py-2 pr-3">Trigger</th>
            <th className="py-2 pr-3">Alarming</th>
            <th className="py-2 pr-3">Findings</th>
            <th className="py-2 pr-3">Checked</th>
            <th className="py-2 pr-3">API calls</th>
            <th className="py-2 pr-3">Email</th>
            <th className="py-2 pr-3">Duration</th>
          </tr>
        </thead>
        <tbody>
          {props.runs.map((r) => (
            <tr key={r.id} className={`border-b border-gray-100 ${r.id === props.selectedRunId ? "bg-blue-50" : ""}`}>
              <td className="py-2 pr-3">
                <Link href={`/monitors/${r.monitorId}?run=${r.id}`} className="text-blue-700 hover:underline">
                  {formatDateTime(r.startedAt, props.timezone)}
                </Link>
              </td>
              {props.monitorNames && <td className="py-2 pr-3">{props.monitorNames[r.monitorId] ?? "—"}</td>}
              <td className="py-2 pr-3">
                <StatusBadge status={r.status} />
              </td>
              <td className="py-2 pr-3 text-gray-600">{r.triggeredBy}</td>
              <td className="py-2 pr-3">
                <span className={r.alertCount > 0 ? "font-semibold text-red-700" : "text-gray-600"}>{r.alertCount}</span>
              </td>
              <td className="py-2 pr-3">
                {r.findingsCount}
                {r.newFindingsCount > 0 && <span className="text-red-700"> ({r.newFindingsCount} new)</span>}
              </td>
              <td className="py-2 pr-3 text-gray-600">{r.itemsChecked}</td>
              <td className="py-2 pr-3 text-gray-600">{r.apiCalls}</td>
              <td className="py-2 pr-3" title={r.emailError ?? undefined}>
                {r.emailSent ? (
                  <StatusBadge status="success" label="sent" />
                ) : r.emailError ? (
                  <StatusBadge status="failed" label="not sent" />
                ) : (
                  "—"
                )}
              </td>
              <td className="py-2 pr-3 text-gray-600">{formatDuration(r.startedAt, r.finishedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
