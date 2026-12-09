import { adminPasswordStatus } from "@/core/admin";
import { NextResponse } from "next/server";
import { db } from "@/core/db";
import { errorMessage } from "@/core/errors";
import { schedulerStatus } from "@/core/scheduler";
import { listEngines } from "@/engines/registry";
import { verifySmtp } from "@/notifications/mailer";

export const dynamic = "force-dynamic";

/**
 * Configuration health. Checks the database, opens (without sending) an SMTP
 * connection, and reports each engine's readiness. It makes no paid API calls.
 */
export async function GET() {
  let database: { ok: boolean; message: string };
  try {
    await db.$queryRaw`SELECT 1`;
    database = { ok: true, message: "Connected" };
  } catch (err) {
    database = { ok: false, message: errorMessage(err) };
  }

  const smtp = await verifySmtp();
  const engines = listEngines().map((e) => ({ slug: e.meta.slug, name: e.meta.name, checks: e.checkReadiness() }));
  const admin = adminPasswordStatus();
  const ok = database.ok && smtp.ok && admin.ok && engines.every((e) => e.checks.every((c) => c.ok));

  return NextResponse.json(
    { ok, database, smtp, admin, scheduler: schedulerStatus(), engines },
    { status: ok ? 200 : 503 },
  );
}
