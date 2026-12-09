import { notFound } from "next/navigation";
import { Card } from "@/components/Card";
import { MonitorForm } from "@/components/MonitorForm";
import { NotFoundError } from "@/core/errors";
import { getMonitor } from "@/core/monitors/service";
import { describeEngine, listEngines } from "@/engines/registry";

export const dynamic = "force-dynamic";

export default async function EditMonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const monitor = await getMonitor(id).catch((err) => {
    if (err instanceof NotFoundError) notFound();
    throw err;
  });
  const engines = listEngines().map(describeEngine);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Edit monitor — {monitor.clientName}</h1>
      <Card>
        <MonitorForm engines={engines} monitor={monitor} />
      </Card>
    </div>
  );
}
