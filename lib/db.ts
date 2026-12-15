import { drizzle } from "drizzle-orm/libsql";
import { resolveDbConfig } from "./db-config";
import * as schema from "./schema";
import { createSqliteClient } from "./sqlite-client";

const config = resolveDbConfig();

const client = await createSqliteClient(config.url, config.authToken);

export const db = drizzle(client, { schema });
