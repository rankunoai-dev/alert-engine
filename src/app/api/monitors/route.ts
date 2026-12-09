import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/core/http";
import { createMonitor, listMonitors } from "@/core/monitors/service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ monitors: await listMonitors() });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const monitor = await createMonitor(await readJson(req));
    return NextResponse.json({ monitor }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
