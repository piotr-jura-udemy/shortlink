import { createClient, type Client } from "@libsql/client";

const BUSY_TIMEOUT_MS = 5000;

function isFileUrl(url: string): boolean {
  return url.startsWith("file:");
}

/**
 * Create a libSQL client with busy_timeout and (for file: DBs) WAL.
 *
 * `journal_mode=WAL` persists on the database file. `synchronous=NORMAL` is
 * per-connection; with the default pool (>1) only the first connection sees
 * the startup pragma — extras stay at FULL. That is a durability/speed
 * tradeoff, not a correctness issue. Do not set `concurrency: 1`: a held
 * write transaction would reject other `db.*` calls with TRANSACTION_ACTIVE
 * instead of queuing (`@libsql/client` 0.18 ConnectionPool).
 */
export async function createSqliteClient(
  url: string,
  authToken?: string,
): Promise<Client> {
  const client = createClient({
    url,
    ...(authToken ? { authToken } : {}),
    timeout: BUSY_TIMEOUT_MS,
  });

  if (isFileUrl(url)) {
    await client.execute("PRAGMA journal_mode = WAL");
    // Best-effort on the first connection; pooled extras may remain FULL.
    await client.execute("PRAGMA synchronous = NORMAL");
  }

  return client;
}
