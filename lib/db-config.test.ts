import fc from "fast-check";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveDbConfig, resolveVercelBuildPlan } from "./db-config";

describe("resolveDbConfig", () => {
  const cwd = "/workspace/shortlink";

  it("defaults to sqlite.db in cwd when no DB env vars are set", () => {
    expect(resolveDbConfig({}, cwd)).toEqual({
      kind: "file",
      filePath: path.join(cwd, "sqlite.db"),
      url: `file:${path.join(cwd, "sqlite.db")}`,
    });
  });

  it("resolves a relative SQLITE_PATH against cwd and trims whitespace", () => {
    expect(resolveDbConfig({ SQLITE_PATH: "  data/dev.db  " }, cwd)).toEqual({
      kind: "file",
      filePath: path.join(cwd, "data/dev.db"),
      url: `file:${path.join(cwd, "data/dev.db")}`,
    });
  });

  it("preserves an absolute SQLITE_PATH without prepending cwd", () => {
    expect(resolveDbConfig({ SQLITE_PATH: " /tmp/test.sqlite.db " }, cwd)).toEqual({
      kind: "file",
      filePath: "/tmp/test.sqlite.db",
      url: "file:/tmp/test.sqlite.db",
    });
  });

  it("uses TURSO_DATABASE_URL and trims URL + TURSO_AUTH_TOKEN for remote config", () => {
    expect(
      resolveDbConfig(
        {
          TURSO_DATABASE_URL: "  libsql://shortlink-org.turso.io  ",
          TURSO_AUTH_TOKEN: "  secret-token-123  ",
        },
        cwd,
      ),
    ).toEqual({
      kind: "remote",
      url: "libsql://shortlink-org.turso.io",
      authToken: "secret-token-123",
    });
  });

  it("omits authToken when TURSO_AUTH_TOKEN is missing or blank", () => {
    const withoutToken = resolveDbConfig(
      { TURSO_DATABASE_URL: "http://127.0.0.1:8080" },
      cwd,
    );
    expect(withoutToken).toEqual({
      kind: "remote",
      url: "http://127.0.0.1:8080",
    });
    expect("authToken" in withoutToken).toBe(false);

    const blankToken = resolveDbConfig(
      {
        TURSO_DATABASE_URL: "http://127.0.0.1:8080",
        TURSO_AUTH_TOKEN: "   ",
      },
      cwd,
    );
    expect(blankToken).toEqual({
      kind: "remote",
      url: "http://127.0.0.1:8080",
    });
    expect("authToken" in blankToken).toBe(false);
  });

  it("prefers SQLITE_PATH over TURSO_DATABASE_URL so tests stay isolated", () => {
    expect(
      resolveDbConfig(
        {
          SQLITE_PATH: "/tmp/isolated.db",
          TURSO_DATABASE_URL: "libsql://prod.turso.io",
          TURSO_AUTH_TOKEN: "prod-token",
        },
        cwd,
      ),
    ).toEqual({
      kind: "file",
      filePath: "/tmp/isolated.db",
      url: "file:/tmp/isolated.db",
    });
  });

  it("ignores whitespace-only SQLITE_PATH and falls through to TURSO_DATABASE_URL", () => {
    expect(
      resolveDbConfig(
        {
          SQLITE_PATH: "   ",
          TURSO_DATABASE_URL: "libsql://prod.turso.io",
        },
        cwd,
      ),
    ).toEqual({
      kind: "remote",
      url: "libsql://prod.turso.io",
    });
  });

  it("ignores whitespace-only TURSO_DATABASE_URL and falls back to sqlite.db", () => {
    expect(
      resolveDbConfig({ TURSO_DATABASE_URL: "  \t  " }, cwd),
    ).toEqual({
      kind: "file",
      filePath: path.join(cwd, "sqlite.db"),
      url: `file:${path.join(cwd, "sqlite.db")}`,
    });
  });

  it("uses process.env and process.cwd() defaults when called with no args", () => {
    const prevSqlite = process.env.SQLITE_PATH;
    const prevTurso = process.env.TURSO_DATABASE_URL;
    try {
      process.env.SQLITE_PATH = "relative-from-env.db";
      delete process.env.TURSO_DATABASE_URL;
      expect(resolveDbConfig()).toEqual({
        kind: "file",
        filePath: path.join(process.cwd(), "relative-from-env.db"),
        url: `file:${path.join(process.cwd(), "relative-from-env.db")}`,
      });
    } finally {
      if (prevSqlite === undefined) delete process.env.SQLITE_PATH;
      else process.env.SQLITE_PATH = prevSqlite;
      if (prevTurso === undefined) delete process.env.TURSO_DATABASE_URL;
      else process.env.TURSO_DATABASE_URL = prevTurso;
    }
  });

  it("property: SQLITE_PATH always resolves to a file config whose url prefixes filePath", () => {
    const segment = fc.stringMatching(/^[a-zA-Z0-9._-]{1,12}$/);
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(segment, { minLength: 1, maxLength: 3 }),
        fc.option(fc.webUrl(), { nil: undefined }),
        (isAbs, segments, tursoUrl) => {
          const sqlitePath = (isAbs ? "/" : "") + segments.join("/");
          const config = resolveDbConfig(
            { SQLITE_PATH: sqlitePath, TURSO_DATABASE_URL: tursoUrl },
            cwd,
          );
          expect(config.kind).toBe("file");
          if (config.kind === "file") {
            expect(config.url).toBe(`file:${config.filePath}`);
            expect(path.isAbsolute(config.filePath)).toBe(true);
          }
        },
      ),
    );
  });
});

describe("resolveVercelBuildPlan", () => {
  it("runs migrations before build whenever TURSO_DATABASE_URL is set", () => {
    expect(
      resolveVercelBuildPlan({
        TURSO_DATABASE_URL: "  libsql://shortlink.turso.io  ",
        VERCEL_ENV: "production",
      }),
    ).toEqual({ action: "migrate-and-build" });

    expect(
      resolveVercelBuildPlan({
        TURSO_DATABASE_URL: "libsql://preview.turso.io",
        VERCEL_ENV: "preview",
      }),
    ).toEqual({ action: "migrate-and-build" });
  });

  it("throws in Vercel production when TURSO_DATABASE_URL is missing or blank", () => {
    expect(() =>
      resolveVercelBuildPlan({ VERCEL_ENV: "production" }),
    ).toThrow("TURSO_DATABASE_URL must be set for Vercel production deployments.");

    expect(() =>
      resolveVercelBuildPlan({
        VERCEL_ENV: "production",
        TURSO_DATABASE_URL: "   ",
      }),
    ).toThrow("TURSO_DATABASE_URL must be set for Vercel production deployments.");
  });

  it("skips remote migrations on preview or local builds without TURSO_DATABASE_URL", () => {
    expect(resolveVercelBuildPlan({ VERCEL_ENV: "preview" })).toEqual({
      action: "build-only",
      reason: "TURSO_DATABASE_URL is not set",
    });

    expect(resolveVercelBuildPlan({})).toEqual({
      action: "build-only",
      reason: "TURSO_DATABASE_URL is not set",
    });
  });

  it("reads process.env by default when called with no args", () => {
    const prevTurso = process.env.TURSO_DATABASE_URL;
    const prevVercel = process.env.VERCEL_ENV;
    try {
      process.env.TURSO_DATABASE_URL = "libsql://from-process-env.turso.io";
      delete process.env.VERCEL_ENV;
      expect(resolveVercelBuildPlan()).toEqual({
        action: "migrate-and-build",
      });
    } finally {
      if (prevTurso === undefined) delete process.env.TURSO_DATABASE_URL;
      else process.env.TURSO_DATABASE_URL = prevTurso;
      if (prevVercel === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercel;
    }
  });
});
