import { NextResponse, type NextRequest } from "next/server";
import { getSettings } from "@/core/config/env";

/**
 * Optional HTTP Basic Auth over the whole app (dashboard + API), enabled when
 * BASIC_AUTH_USER and BASIC_AUTH_PASS are both set. The API can trigger paid
 * Serper calls and send email, so enable it anywhere beyond localhost.
 */
function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function middleware(req: NextRequest) {
  const { BASIC_AUTH_USER: user, BASIC_AUTH_PASS: pass } = getSettings();
  if (!user || !pass) return NextResponse.next();

  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const sep = decoded.indexOf(":");
      if (sep >= 0 && safeEqual(decoded.slice(0, sep), user) && safeEqual(decoded.slice(sep + 1), pass)) {
        return NextResponse.next();
      }
    } catch {
      // fall through to 401
    }
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="RankUno Alert Engine"' },
  });
}

export const config = {
  // /api/live is the deploy healthcheck; it reveals nothing but "up".
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/live).*)"],
};
