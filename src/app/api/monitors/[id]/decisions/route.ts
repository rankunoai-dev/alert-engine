import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/core/http";
import { getMonitor } from "@/core/monitors/service";
import { listDecisions, setDecision } from "@/core/triage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  try {
    const { id } = await params;
    await getMonitor(id);
    return NextResponse.json({ decisions: await listDecisions(id) });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Body: { scope: "group"|"finding", key, label?, decision: "approved"|"ignored"|"threat", note?, password }. */
export async function POST(req: Request, { params }: Params) {
  try {
    const { id } = await params;
    return NextResponse.json({ decision: await setDecision(id, await readJson(req)) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
