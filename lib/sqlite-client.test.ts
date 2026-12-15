import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, executeMock } = vi.hoisted(() => {
  const executeMock = vi.fn(async () => ({ rows: [] }));
  const createClientMock = vi.fn<
    (config: Record<string, unknown>) => { execute: typeof executeMock }
  >(() => ({
    execute: executeMock,
  }));
  return { createClientMock, executeMock };
});

vi.mock("@libsql/client", () => ({
  createClient: createClientMock,
}));

import { createSqliteClient } from "./sqlite-client";

describe("createSqliteClient", () => {
  beforeEach(() => {
    createClientMock.mockClear();
    executeMock.mockClear();
  });

  it("passes timeout 5000 and enables WAL pragmas for file URLs", async () => {
    const url = "file:/tmp/shortlink-test.db";
    const client = await createSqliteClient(url);

    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(createClientMock).toHaveBeenCalledWith({
      url,
      timeout: 5000,
    });
    expect(executeMock).toHaveBeenNthCalledWith(1, "PRAGMA journal_mode = WAL");
    expect(executeMock).toHaveBeenNthCalledWith(
      2,
      "PRAGMA synchronous = NORMAL",
    );
    expect(client).toBe(createClientMock.mock.results[0]?.value);
  });

  it("still sets timeout but skips WAL pragmas for non-file URLs", async () => {
    const url = "libsql://example.turso.io";
    await createSqliteClient(url);

    expect(createClientMock).toHaveBeenCalledWith({
      url,
      timeout: 5000,
    });
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("forwards authToken when provided for remote libSQL URLs", async () => {
    const url = "libsql://example.turso.io";
    const authToken = "turso-auth-token";
    await createSqliteClient(url, authToken);

    expect(createClientMock).toHaveBeenCalledWith({
      url,
      authToken,
      timeout: 5000,
    });
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("omits authToken when passed an empty string", async () => {
    const url = "libsql://example.turso.io";
    await createSqliteClient(url, "");

    expect(createClientMock).toHaveBeenCalledWith({
      url,
      timeout: 5000,
    });
    const configArg = createClientMock.mock.calls[0]?.[0];
    expect(configArg).toBeDefined();
    expect("authToken" in (configArg ?? {})).toBe(false);
  });
});
