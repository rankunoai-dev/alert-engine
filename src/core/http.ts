import { NextResponse } from "next/server";
import { AlertError } from "@/core/errors";
import { createLogger } from "@/core/logger";

const logger = createLogger("api");

/** Maps any thrown error to a JSON response. Unknown errors become a generic 500. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof AlertError) {
    return NextResponse.json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status });
  }
  logger.error("unhandled API error", { error: err });
  return NextResponse.json({ error: { code: "internal_error", message: "Internal server error" } }, { status: 500 });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
