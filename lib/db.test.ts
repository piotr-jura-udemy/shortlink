import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createSqliteClientMock, drizzleMock } = vi.hoisted(() => {
  const fakeClient = { execute: vi.fn() };
  const fakeDb = { __db: true };
  return {
    createSqliteClientMock: vi.fn(async () => fakeClient),
    drizzleMock: vi.fn(() => fakeDb),
  };
});

vi.mock("./sqlite-client", () => ({
  createSqliteClient: createSqliteClientMock,
}));

vi.mock("drizzle-orm/libsql", () => ({
  drizzle: drizzleMock,
}));

describe("lib/db module initialization", () => {
  const origSqlite = process.env.SQLITE_PATH;
  const origTursoUrl = process.env.TURSO_DATABASE_URL;
  const origTursoToken = process.env.TURSO_AUTH_TOKEN;

  beforeEach(() => {
    vi.resetModules();
    createSqliteClientMock.mockClear();
    drizzleMock.mockClear();
    delete process.env.SQLITE_PATH;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;
  });

  afterEach(() => {
    if (origSqlite === undefined) delete process.env.SQLITE_PATH;
    else process.env.SQLITE_PATH = origSqlite;
    if (origTursoUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = origTursoUrl;
    if (origTursoToken === undefined) delete process.env.TURSO_AUTH_TOKEN;
    else process.env.TURSO_AUTH_TOKEN = origTursoToken;
  });

  it("connects to Turso with authToken when TURSO_DATABASE_URL is configured", async () => {
    process.env.TURSO_DATABASE_URL = "libsql://shortlink.turso.io";
    process.env.TURSO_AUTH_TOKEN = "token-abc";

    const mod = await import("./db");

    expect(createSqliteClientMock).toHaveBeenCalledWith(
      "libsql://shortlink.turso.io",
      "token-abc",
    );
    expect(drizzleMock).toHaveBeenCalledWith(
      await createSqliteClientMock.mock.results[0]?.value,
      expect.objectContaining({ schema: expect.any(Object) }),
    );
    expect(mod.db).toBe(drizzleMock.mock.results[0]?.value);
  });

  it("connects to local file without authToken when SQLITE_PATH is configured", async () => {
    process.env.SQLITE_PATH = "/tmp/local-shortlink.db";
    process.env.TURSO_DATABASE_URL = "libsql://should-not-be-used.turso.io";
    process.env.TURSO_AUTH_TOKEN = "token-ignored";

    await import("./db");

    expect(createSqliteClientMock).toHaveBeenCalledWith(
      "file:/tmp/local-shortlink.db",
      undefined,
    );
  });
});
