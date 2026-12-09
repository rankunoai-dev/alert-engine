import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/core/http";
import { deleteDecision } from "@/core/triage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; decisionId: string }> };

/** Undo a decision. Body: { password }. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const { id, decisionId } = await params;
    const body = await readJson(req);
    await deleteDecision(id, decisionId, body && typeof body === "object" ? (body as { password?: unknown }).password : undefined);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
