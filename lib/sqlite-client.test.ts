import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, executeMock } = vi.hoisted(() => {
  const executeMock = vi.fn(async () => ({ rows: [] }));
  const createClientMock = vi.fn(() => ({ execute: executeMock }));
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
});
