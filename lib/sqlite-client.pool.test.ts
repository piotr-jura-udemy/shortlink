import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createSqliteClient } from "./sqlite-client";

/**
 * Regression: concurrency:1 made an open write transaction reject other
 * client.execute calls with TRANSACTION_ACTIVE. Default pool must allow
 * concurrent reads while a transaction is held.
 */
describe("createSqliteClient pool vs transactions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-sqlite-pool-"));
  const dbPath = path.join(tmpDir, "pool.sqlite.db");

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("allows a concurrent query while a write transaction is open", async () => {
    const client = await createSqliteClient(`file:${dbPath}`);
    await client.execute(
      "CREATE TABLE IF NOT EXISTS pool_probe (id INTEGER PRIMARY KEY)",
    );

    const tx = await client.transaction("write");
    try {
      await tx.execute("INSERT INTO pool_probe (id) VALUES (1)");
      await expect(client.execute("SELECT 1 AS ok")).resolves.toBeTruthy();
    } finally {
      await tx.rollback();
    }
  });
});
