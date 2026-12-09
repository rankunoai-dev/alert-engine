import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminPassword } from "@/core/admin";
import { errorResponse, readJson } from "@/core/http";
import { startMonitorRun } from "@/core/runner/run-monitor";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ sendEmail: z.boolean().default(true), adminPassword: z.unknown().optional() });

/**
 * Starts a manual run and returns at once (202) with the run id; the run keeps
 * going in the background. Poll GET /api/runs/:runId for progress.
 * Body: { adminPassword, sendEmail? }. Manual runs spend credits, so they need the admin password.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = bodySchema.parse(await readJson(req));
    verifyAdminPassword(body.adminPassword);
    const { runId } = await startMonitorRun(id, { trigger: "manual", sendEmail: body.sendEmail });
    return NextResponse.json({ runId }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
