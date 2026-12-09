import { Card } from "@/components/Card";
import { MonitorForm } from "@/components/MonitorForm";
import { describeEngine, listEngines } from "@/engines/registry";

export const dynamic = "force-dynamic";

export default async function NewMonitorPage({ searchParams }: { searchParams: Promise<{ engine?: string }> }) {
  const { engine } = await searchParams;
  const engines = listEngines().map(describeEngine);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">New client monitor</h1>
      <Card>
        <MonitorForm engines={engines} initialEngineSlug={engine} />
      </Card>
    </div>
  );
}
