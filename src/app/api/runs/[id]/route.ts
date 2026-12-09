import { NextResponse } from "next/server";
import { errorResponse } from "@/core/http";
import { getRunWithFindings } from "@/core/runs";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json(await getRunWithFindings(id));
  } catch (err) {
    return errorResponse(err);
  }
}
