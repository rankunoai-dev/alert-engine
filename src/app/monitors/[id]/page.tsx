import Link from "next/link";
import { notFound } from "next/navigation";
import { ApproveMonitorButton } from "@/components/ApproveMonitorButton";
import { Card } from "@/components/Card";
import { DecisionsList } from "@/components/DecisionsList";
import { FindingsTable } from "@/components/FindingsTable";
import { MonitorActions } from "@/components/MonitorActions";
import { RunNowButton } from "@/components/RunNowButton";
import { RunsTable } from "@/components/RunsTable";
import { StatusBadge } from "@/components/StatusBadge";
import { describeCron, formatDateTime } from "@/components/format";
import { NotFoundError } from "@/core/errors";
import { getMonitor } from "@/core/monitors/service";
import { getRunWithFindings, listRuns } from "@/core/runs";
import { getNextRun } from "@/core/scheduler";
import { listDecisions } from "@/core/triage";
import { findEngine } from "@/engines/registry";
import type { StatLine } from "@/engines/types";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string }> };

export default async function MonitorPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { run: runParam } = await searchParams;

  const monitor = await getMonitor(id).catch((err) => {
    if (err instanceof NotFoundError) notFound();
    throw err;
  });
  const engine = findEngine(monitor.engineSlug);
  const [runs, decisions] = await Promise.all([listRuns({ monitorId: id, take: 30 }), listDecisions(id)]);
  const selectedId = runParam ?? runs[0]?.id;
  const selected = selectedId ? await getRunWithFindings(selectedId).catch(() => null) : null;
  const selectedRun = selected && selected.run.monitorId === id ? selected : null;

  const parsedConfig = engine?.configSchema.safeParse(monitor.config);
  const estimatedCalls = engine && parsedConfig?.success ? engine.estimateApiCalls(parsedConfig.data) : 0;
  const plannedWork = engine?.plannedWork && parsedConfig?.success ? engine.plannedWork(parsedConfig.data) : [];
  const statLines: StatLine[] =
    selectedRun && engine?.summarizeStats ? engine.summarizeStats(selectedRun.run.stats) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/" className="text-sm text-gray-500 hover:underline">
            ← Dashboard
          </Link>
          <h1 className="mt-1 text-2xl font-semibold">
            {monitor.clientName}
            {monitor.label && <span className="text-gray-500"> · {monitor.label}</span>}
          </h1>
          <p className="text-sm text-gray-600">{engine?.meta.name ?? `Unknown engine: ${monitor.engineSlug}`}</p>
          <div className="mt-3">
            <MonitorActions
              monitorId={monitor.id}
              monitorName={monitor.label ? `${monitor.clientName} · ${monitor.label}` : monitor.clientName}
              isEnabled={monitor.isEnabled}
              hasPassword={monitor.hasPassword}
            />
          </div>
        </div>
        {engine && <RunNowButton monitorId={monitor.id} estimatedCalls={estimatedCalls} isApproved={monitor.isApproved} />}
      </div>

      {!monitor.isApproved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Waiting for admin approval</p>
            <p>This monitor will not run, on schedule or manually, until an admin approves it with the admin password.</p>
          </div>
          <ApproveMonitorButton
            monitorId={monitor.id}
            monitorName={monitor.label ? `${monitor.clientName} · ${monitor.label}` : monitor.clientName}
          />
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Schedule & delivery">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-gray-500">State</dt>
            <dd>
              {monitor.isApproved ? (
                <StatusBadge status={monitor.isEnabled ? "enabled" : "disabled"} label={monitor.isEnabled ? "enabled" : "paused"} />
              ) : (
                <StatusBadge status="pending" label="awaiting approval" />
              )}
            </dd>
            <dt className="text-gray-500">Schedule</dt>
            <dd>
              {describeCron(monitor.cronExpr)} <code className="text-xs text-gray-500">{monitor.cronExpr}</code>
            </dd>
            <dt className="text-gray-500">Timezone</dt>
            <dd>{monitor.timezone}</dd>
            <dt className="text-gray-500">Next run</dt>
            <dd>{monitor.isEnabled && monitor.isApproved ? formatDateTime(getNextRun(monitor.id), monitor.timezone) : "—"}</dd>
            <dt className="text-gray-500">Recipients</dt>
            <dd className="break-all">{monitor.recipientEmails.join(", ")}</dd>
          </dl>
        </Card>
        <Card title="Engine settings">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {engine?.configFields.map((f) => {
              const v = monitor.config[f.key];
              const shown = Array.isArray(v) ? (v.length ? v.join(", ") : "—") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v ?? "—");
              return [
                <dt key={`${f.key}-l`} className="text-gray-500">
                  {f.label}
                </dt>,
                <dd key={`${f.key}-v`} className="break-words">
                  {shown}
                </dd>,
              ];
            })}
          </dl>
          {plannedWork.length > 0 && (
            <details className="mt-4 rounded-md border border-gray-200 text-sm">
              <summary className="cursor-pointer select-none px-3 py-2 font-medium">
                Searches this monitor runs ({plannedWork.reduce((n, g) => n + g.items.length, 0)}, up to {estimatedCalls} credits per run)
              </summary>
              <div className="space-y-3 border-t border-gray-100 px-3 py-2">
                {plannedWork.map((g) => (
                  <div key={g.label}>
                    <p className="text-xs font-semibold uppercase text-gray-500">{g.label}</p>
                    <ul className="mt-1 space-y-0.5">
                      {g.items.map((q) => (
                        <li key={q}>
                          <code className="break-all text-xs">{q}</code>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          )}
        </Card>
      </div>

      {selectedRun && (
        <Card
          title={`Run · ${formatDateTime(selectedRun.run.startedAt, monitor.timezone)}`}
          action={<StatusBadge status={selectedRun.run.status} />}
        >
          <div className="space-y-4">
            {selectedRun.run.status === "running" && <p className="text-sm text-blue-700">This run is still in progress. Refresh to update.</p>}
            {selectedRun.run.errorMessage && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{selectedRun.run.errorMessage}</p>}
            {selectedRun.run.warnings.length > 0 && (
              <ul className="list-disc rounded-md bg-amber-50 py-2 pl-8 pr-3 text-sm text-amber-800">
                {selectedRun.run.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600">
              {statLines.map((s) => (
                <span key={s.label}>
                  {s.label}: <strong className="text-gray-900">{s.value}</strong>
                </span>
              ))}
              {selectedRun.run.suppressedCount > 0 && (
                <span>
                  Hidden by your decisions: <strong className="text-gray-900">{selectedRun.run.suppressedCount}</strong>
                </span>
              )}
              <span>
                API calls: <strong className="text-gray-900">{selectedRun.run.apiCalls}</strong>
              </span>
              <span>
                Email:{" "}
                <strong
                  className={selectedRun.run.emailSent ? "text-green-700" : selectedRun.run.emailError ? "text-red-700" : "text-gray-500"}
                >
                  {selectedRun.run.emailSent ? "sent" : selectedRun.run.emailError ?? "sending…"}
                </strong>
              </span>
            </div>
            {engine && (
              <FindingsTable
                findings={selectedRun.findings}
                findingTypes={engine.findingTypes}
                columns={engine.findingColumns}
                triage={{ monitorId: monitor.id, hasPassword: monitor.hasPassword, decisions }}
              />
            )}
          </div>
        </Card>
      )}

      <Card title={`Your decisions (${decisions.length})`}>
        <DecisionsList monitorId={monitor.id} hasPassword={monitor.hasPassword} decisions={decisions} timezone={monitor.timezone} />
      </Card>

      <Card title="Run history">
        <RunsTable runs={runs} selectedRunId={selectedRun?.run.id} timezone={monitor.timezone} />
      </Card>
    </div>
  );
}
