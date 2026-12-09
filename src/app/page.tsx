import Link from "next/link";
import { Card } from "@/components/Card";
import { ApproveMonitorButton } from "@/components/ApproveMonitorButton";
import { MonitorActions } from "@/components/MonitorActions";
import { adminPasswordStatus } from "@/core/admin";
import { RunsTable } from "@/components/RunsTable";
import { StatusBadge } from "@/components/StatusBadge";
import { describeCron, formatDateTime } from "@/components/format";
import { listMonitors } from "@/core/monitors/service";
import { listRuns } from "@/core/runs";
import { getNextRun, schedulerStatus } from "@/core/scheduler";
import { describeEngine, listEngines } from "@/engines/registry";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const engines = listEngines().map(describeEngine);
  const [monitors, runs] = await Promise.all([listMonitors(), listRuns({ take: 20 })]);
  const admin = adminPasswordStatus();
  const lastRunByMonitor = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!lastRunByMonitor.has(r.monitorId)) lastRunByMonitor.set(r.monitorId, r);
  const names = Object.fromEntries(monitors.map((m) => [m.id, m.label ? `${m.clientName} · ${m.label}` : m.clientName]));
  const engineName = Object.fromEntries(engines.map((e) => [e.slug, e.name]));
  const scheduler = schedulerStatus();

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-gray-500">
            Scheduler: {scheduler.started ? `running · ${scheduler.scheduledMonitors} monitor(s) scheduled` : scheduler.enabled ? "starting…" : "disabled in this process"}
          </p>
        </div>
      </div>

      {!admin.ok && (
        <p className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <b>Admin password not set up.</b> {admin.message}. Add it to the server&apos;s environment variables and restart.
        </p>
      )}

      <section>
        <h2 className="mb-3 font-semibold">Alert engines</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {engines.map((e) => {
            const count = monitors.filter((m) => m.engineSlug === e.slug).length;
            const ready = e.readiness.every((c) => c.ok);
            return (
              <div key={e.slug} className="rounded-lg border border-gray-200 bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold">{e.name}</h3>
                  <StatusBadge status={ready ? "success" : "failed"} label={ready ? "ready" : "needs setup"} />
                </div>
                <p className="mt-1 text-sm text-gray-600">{e.description}</p>
                <ul className="mt-3 space-y-0.5 text-xs text-gray-500">
                  {e.readiness.map((c) => (
                    <li key={c.name}>
                      {c.ok ? "✓" : "✗"} {c.name}: {c.message}
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex items-center justify-between text-sm">
                  <span className="text-gray-500">{count} monitor(s)</span>
                  <Link href={`/monitors/new?engine=${e.slug}`} className="text-blue-700 hover:underline">
                    + New monitor
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <Card title="Monitors">
        {monitors.length === 0 ? (
          <p className="text-sm text-gray-500">
            No monitors yet. <Link href="/monitors/new" className="text-blue-700 hover:underline">Create the first one</Link>.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                <tr>
                  <th className="py-2 pr-3">Client</th>
                  <th className="py-2 pr-3">Engine</th>
                  <th className="py-2 pr-3">Schedule</th>
                  <th className="py-2 pr-3">Next run</th>
                  <th className="py-2 pr-3">Last run</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {monitors.map((m) => {
                  const last = lastRunByMonitor.get(m.id);
                  return (
                    <tr key={m.id} className="border-b border-gray-100">
                      <td className="py-2 pr-3">
                        <Link href={`/monitors/${m.id}`} className="font-medium text-blue-700 hover:underline">
                          {names[m.id]}
                        </Link>
                      </td>
                      <td className="py-2 pr-3 text-gray-600">{engineName[m.engineSlug] ?? m.engineSlug}</td>
                      <td className="py-2 pr-3 text-gray-600">
                        {describeCron(m.cronExpr)} <span className="text-xs">({m.timezone})</span>
                      </td>
                      <td className="py-2 pr-3 text-gray-600">{m.isEnabled && m.isApproved ? formatDateTime(getNextRun(m.id), m.timezone) : "—"}</td>
                      <td className="py-2 pr-3">
                        {last ? (
                          <span className="flex items-center gap-2">
                            <StatusBadge status={last.status} />
                            <span className={last.alertCount > 0 ? "font-medium text-red-700" : "text-gray-600"}>
                              {last.alertCount} alarming
                            </span>
                            <span className="text-xs text-gray-500">of {last.findingsCount}</span>
                          </span>
                        ) : (
                          <span className="text-gray-400">{m.lastRunAt ? formatDateTime(m.lastRunAt, m.timezone) : "never"}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {m.isApproved ? (
                          <StatusBadge status={m.isEnabled ? "enabled" : "disabled"} label={m.isEnabled ? "enabled" : "paused"} />
                        ) : (
                          <span className="flex items-center gap-2">
                            <StatusBadge status="pending" label="awaiting approval" />
                            <ApproveMonitorButton monitorId={m.id} monitorName={names[m.id]} compact />
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <MonitorActions monitorId={m.id} monitorName={names[m.id]} isEnabled={m.isEnabled} hasPassword={m.hasPassword} compact />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent runs">
        <RunsTable runs={runs} monitorNames={names} />
      </Card>
    </div>
  );
}
