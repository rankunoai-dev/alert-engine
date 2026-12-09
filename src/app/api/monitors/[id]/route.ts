import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/core/http";
import { deleteMonitor, getMonitor, updateMonitor } from "@/core/monitors/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  try {
    const { id } = await params;
    return NextResponse.json({ monitor: await getMonitor(id) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const { id } = await params;
    return NextResponse.json({ monitor: await updateMonitor(id, await readJson(req)) });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Body: `{ "password": "..." }`. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const { id } = await params;
    const body = await readJson(req);
    await deleteMonitor(id, body && typeof body === "object" ? (body as { password?: unknown }).password : undefined);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
