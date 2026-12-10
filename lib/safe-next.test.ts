import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next";

function isUnsafeNext(value: string): boolean {
  return (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    value.includes("://") ||
    /[\u0000-\u001f\u007f\s]/.test(value)
  );
}

describe("safeNextPath", () => {
  it("defaults to /app for missing or empty values", () => {
    expect(safeNextPath(undefined)).toBe("/app");
    expect(safeNextPath(null)).toBe("/app");
    expect(safeNextPath("")).toBe("/app");
    expect(safeNextPath(123)).toBe("/app");
  });

  it("allows same-origin relative paths", () => {
    expect(safeNextPath("/app")).toBe("/app");
    expect(safeNextPath("/app?q=docs")).toBe("/app?q=docs");
    expect(safeNextPath("/login")).toBe("/login");
  });

  it("rejects protocol-relative and absolute URLs", () => {
    expect(safeNextPath("//evil.com")).toBe("/app");
    expect(safeNextPath("https://evil.com")).toBe("/app");
    expect(safeNextPath("http://evil.com/path")).toBe("/app");
  });

  it("rejects backslash open-redirect bypasses", () => {
    expect(safeNextPath("/\\evil.com")).toBe("/app");
    expect(safeNextPath("/\\\\evil.com")).toBe("/app");
    expect(safeNextPath("/%5Cevil.com")).toBe("/app");
    expect(safeNextPath("/%5c%5cevil.com")).toBe("/app");
  });

  it("rejects encoded protocol-relative paths", () => {
    expect(safeNextPath("/%2F%2Fevil.com")).toBe("/app");
  });

  it("rejects whitespace and control characters", () => {
    expect(safeNextPath("/app\n")).toBe("/app");
    expect(safeNextPath("/ app")).toBe("/app");
  });

  it("never returns an open-redirect shape for any string input", () => {
    fc.assert(
      fc.property(fc.string(), (next) => {
        const result = safeNextPath(next);
        expect(result.startsWith("/")).toBe(true);
        expect(result.startsWith("//")).toBe(false);
        expect(result.includes("\\")).toBe(false);
        expect(result.includes("://")).toBe(false);
        expect(/[\u0000-\u001f\u007f\s]/.test(result)).toBe(false);
      }),
    );
  });

  it("is idempotent on its own outputs", () => {
    fc.assert(
      fc.property(fc.string(), (next) => {
        const once = safeNextPath(next);
        expect(safeNextPath(once)).toBe(once);
      }),
    );
  });

  it("keeps already-safe relative paths", () => {
    const safeSuffix = fc
      .stringMatching(/^[A-Za-z0-9_?=&.-]+$/)
      .filter((s) => s.length > 0);

    fc.assert(
      fc.property(safeSuffix, (suffix) => {
        const next = `/${suffix}`;
        expect(isUnsafeNext(next)).toBe(false);
        expect(safeNextPath(next)).toBe(next);
      }),
    );
  });
});
