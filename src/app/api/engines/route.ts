import { NextResponse } from "next/server";
import { describeEngine, listEngines } from "@/engines/registry";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ engines: listEngines().map(describeEngine) });
}
