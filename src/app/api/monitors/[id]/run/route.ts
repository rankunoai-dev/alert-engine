import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, readJson } from "@/core/http";
import { startMonitorRun } from "@/core/runner/run-monitor";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ sendEmail: z.boolean().default(true) });

/**
 * Starts a manual run and returns at once (202) with the run id; the run keeps
 * going in the background. Poll GET /api/runs/:runId for progress.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = bodySchema.parse(await readJson(req));
    const { runId } = await startMonitorRun(id, { trigger: "manual", sendEmail: body.sendEmail });
    return NextResponse.json({ runId }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
