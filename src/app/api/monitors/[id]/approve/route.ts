import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/core/http";
import { approveMonitor } from "@/core/monitors/service";

export const dynamic = "force-dynamic";

/** Approve a new monitor so it starts running. Body: { adminPassword }. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await readJson(req);
    const adminPassword = body && typeof body === "object" ? (body as { adminPassword?: unknown }).adminPassword : undefined;
    return NextResponse.json({ monitor: await approveMonitor(id, adminPassword) });
  } catch (err) {
    return errorResponse(err);
  }
}
