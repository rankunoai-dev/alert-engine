import { NextResponse } from "next/server";
import { db } from "@/core/db";
import { errorMessage } from "@/core/errors";

export const dynamic = "force-dynamic";

/**
 * Liveness probe for the hosting platform's deploy healthcheck: 200 when the
 * app is up and the database answers. Unlike /api/health it ignores SMTP and
 * API keys, and it is exempt from Basic Auth (see middleware.ts), so a
 * deploy is not rejected just because email is not configured yet.
 */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: errorMessage(err) }, { status: 503 });
  }
}
