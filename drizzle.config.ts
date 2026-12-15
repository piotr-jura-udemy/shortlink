import { defineConfig } from "drizzle-kit";
import { resolveDbConfig } from "./lib/db-config";

const dbConfig = resolveDbConfig();

export default defineConfig(
  dbConfig.kind === "remote"
    ? {
        schema: "./lib/schema.ts",
        out: "./drizzle",
        dialect: "turso",
        dbCredentials: {
          url: dbConfig.url,
          authToken: dbConfig.authToken,
        },
      }
    : {
        schema: "./lib/schema.ts",
        out: "./drizzle",
        dialect: "sqlite",
        dbCredentials: {
          url: dbConfig.filePath,
        },
      },
);
