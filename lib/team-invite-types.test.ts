import { describe, expect, it } from "vitest";
import { INVITE_TTL_MS, inviteUrlFor } from "./team-invite-types";

describe("team-invite-types", () => {
  it("builds invite URLs from the token id", () => {
    expect(inviteUrlFor("abc123")).toBe("/invite/abc123");
    expect(inviteUrlFor("")).toBe("/invite/");
  });

  it("keeps invite TTL at seven days", () => {
    expect(INVITE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
