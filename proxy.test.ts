import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("better-auth/cookies", () => ({
  getSessionCookie: vi.fn(),
}));

import { getSessionCookie } from "better-auth/cookies";
import { config, proxy } from "./proxy";

describe("proxy session gate", () => {
  beforeEach(() => {
    vi.mocked(getSessionCookie).mockReset();
  });

  it("only matches dashboard /app paths so /api/mcp stays ungated", () => {
    expect(config.matcher).toEqual(["/app", "/app/:path*"]);
    expect(
      config.matcher.some(
        (pattern) => pattern.includes("api") || pattern.includes("mcp"),
      ),
    ).toBe(false);
  });

  it("redirects unauthenticated /app requests to login", () => {
    vi.mocked(getSessionCookie).mockReturnValue(null);
    const request = new NextRequest("http://localhost:3000/app/links");
    const response = proxy(request);
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Fapp%2Flinks");
  });

  it("lets authenticated requests through without redirecting", () => {
    vi.mocked(getSessionCookie).mockReturnValue("session-cookie-value");
    const request = new NextRequest("http://localhost:3000/app/links");
    const response = proxy(request);
    expect(response.status).not.toBe(307);
    expect(response.headers.get("location")).toBeNull();
    expect(getSessionCookie).toHaveBeenCalledWith(request);
  });
});
