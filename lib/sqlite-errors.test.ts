import { describe, expect, it } from "vitest";
import { isSqliteUniqueConstraintError } from "./sqlite-errors";

describe("isSqliteUniqueConstraintError", () => {
  it("rejects null, undefined, and non-objects without throwing", () => {
    expect(isSqliteUniqueConstraintError(null)).toBe(false);
    expect(isSqliteUniqueConstraintError(undefined)).toBe(false);
    expect(isSqliteUniqueConstraintError("UNIQUE constraint failed")).toBe(
      false,
    );
    expect(isSqliteUniqueConstraintError(2067)).toBe(false);
  });

  it("rejects functions even when they carry unique-looking properties", () => {
    const fn = Object.assign(() => undefined, {
      code: "SQLITE_CONSTRAINT_UNIQUE",
    });
    expect(typeof fn).toBe("function");
    expect(isSqliteUniqueConstraintError(fn)).toBe(false);
  });

  it("stops walking when a cause is a non-object", () => {
    expect(
      isSqliteUniqueConstraintError({
        cause: 42,
      }),
    ).toBe(false);
  });

  it("detects SQLITE_CONSTRAINT_UNIQUE via code alone", () => {
    expect(
      isSqliteUniqueConstraintError({ code: "SQLITE_CONSTRAINT_UNIQUE" }),
    ).toBe(true);
  });

  it("detects SQLITE_CONSTRAINT_UNIQUE via extendedCode alone", () => {
    expect(
      isSqliteUniqueConstraintError({
        extendedCode: "SQLITE_CONSTRAINT_UNIQUE",
      }),
    ).toBe(true);
  });

  it("treats SQLITE_CONSTRAINT as unique only for unique-ish messages", () => {
    expect(
      isSqliteUniqueConstraintError({
        code: "SQLITE_CONSTRAINT",
        message: "unique",
      }),
    ).toBe(true);
    expect(
      isSqliteUniqueConstraintError({
        code: "SQLITE_CONSTRAINT",
        message: "FOREIGN KEY constraint failed",
      }),
    ).toBe(false);
    expect(
      isSqliteUniqueConstraintError({ code: "SQLITE_CONSTRAINT" }),
    ).toBe(false);
  });

  it("does not treat a bare 'unique' message as a hit without CONSTRAINT code", () => {
    expect(isSqliteUniqueConstraintError({ message: "unique" })).toBe(false);
  });

  it("detects UNIQUE constraint failed messages without a code", () => {
    expect(
      isSqliteUniqueConstraintError({
        message: "UNIQUE constraint failed: organization.slug",
      }),
    ).toBe(true);
    expect(
      isSqliteUniqueConstraintError({
        message: "database is locked",
      }),
    ).toBe(false);
  });

  it("ignores non-string message values even if they stringify to a unique phrase", () => {
    const message = {
      toString() {
        return "UNIQUE constraint failed: links.slug";
      },
    };
    expect(isSqliteUniqueConstraintError({ message })).toBe(false);
    expect(
      isSqliteUniqueConstraintError({
        code: "SQLITE_CONSTRAINT",
        message: {
          toString() {
            return "unique";
          },
        },
      }),
    ).toBe(false);
  });

  it("does not treat every string message as a unique failure", () => {
    expect(
      isSqliteUniqueConstraintError({
        code: "SQLITE_BUSY",
        message: "database is locked",
      }),
    ).toBe(false);
  });

  it("detects rawCode 2067 and rejects other raw codes", () => {
    expect(isSqliteUniqueConstraintError({ rawCode: 2067 })).toBe(true);
    expect(isSqliteUniqueConstraintError({ rawCode: 5 })).toBe(false);
  });

  it("returns false for empty unrelated objects", () => {
    expect(isSqliteUniqueConstraintError({})).toBe(false);
  });

  it("walks a Drizzle-style cause chain to find the driver error", () => {
    expect(
      isSqliteUniqueConstraintError({
        message: "Failed query: insert into links",
        cause: { code: "SQLITE_CONSTRAINT_UNIQUE" },
      }),
    ).toBe(true);
  });

  it("finds a unique error nested three causes deep", () => {
    expect(
      isSqliteUniqueConstraintError({
        cause: {
          cause: {
            cause: { code: "SQLITE_CONSTRAINT_UNIQUE" },
          },
        },
      }),
    ).toBe(true);
  });

  it("does not walk forever: unique past depth 4 is ignored", () => {
    expect(
      isSqliteUniqueConstraintError({
        cause: {
          cause: {
            cause: {
              cause: { code: "SQLITE_CONSTRAINT_UNIQUE" },
            },
          },
        },
      }),
    ).toBe(false);
  });

  it("stops on circular cause chains instead of hanging", () => {
    const cycle: { cause?: unknown } = {};
    cycle.cause = cycle;
    expect(isSqliteUniqueConstraintError(cycle)).toBe(false);
  });
});
