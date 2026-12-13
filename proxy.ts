import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

export function proxy(request: NextRequest) {
  const sessionCookie = getSessionCookie(request);

  // Optimistic gate only — authoritative checks live in layouts / Server Actions.
  if (!sessionCookie) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

// Session cookie gate for the human dashboard only. Bearer MCP at `/api/mcp`
// (and Better Auth at `/api/auth/*`) must stay outside this matcher.
export const config = {
  matcher: ["/app", "/app/:path*"],
};
