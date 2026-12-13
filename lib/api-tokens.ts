import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "./db";
import { member, workspaceApiToken } from "./schema";
import { isSqliteUniqueConstraintError } from "./sqlite-errors";
import { canManageMembers } from "./team-permissions";

export const TOKEN_PREFIX = "slk_";
export const TOKEN_PREFIX_DISPLAY_LENGTH = 8;
const TOKEN_RANDOM_BYTES = 32;

export type WorkspaceApiTokenMeta = {
  organizationId: string;
  tokenPrefix: string;
  createdBy: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
};

export type GenerateApiTokenResult =
  | { success: true; token: string; meta: WorkspaceApiTokenMeta }
  | { success: false; error: string };

export type RevokeApiTokenResult =
  | { success: true }
  | { success: false; error: string };

export type VerifyApiTokenResult = {
  organizationId: string;
} | null;

type DbClient = Pick<typeof db, "select" | "insert" | "update" | "delete">;

/** SHA-256 hex digest of a plaintext bearer token (UTF-8 string bytes). */
export function hashApiToken(plaintext: string): string {
  // Omit explicit encoding: Node's default for strings is utf8, and an empty
  // encoding string is treated the same — so pinning "utf8" here is untestable.
  return createHash("sha256").update(plaintext).digest("hex");
}

/** Unguessable bearer secret; plaintext is returned only to the caller. */
export function mintApiTokenPlaintext(): string {
  return `${TOKEN_PREFIX}${randomBytes(TOKEN_RANDOM_BYTES).toString("base64url")}`;
}

export function apiTokenDisplayPrefix(plaintext: string): string {
  return plaintext.slice(0, TOKEN_PREFIX_DISPLAY_LENGTH);
}

async function loadCallerRole(
  client: DbClient,
  userId: string,
  organizationId: string,
): Promise<string | null> {
  const rows = await client
    .select({ role: member.role })
    .from(member)
    .where(
      and(eq(member.userId, userId), eq(member.organizationId, organizationId)),
    )
    .limit(1);
  return rows[0]?.role ?? null;
}

function requireManager(role: string | null): string | null {
  if (!role) return "Organization not found";
  if (!canManageMembers(role)) {
    return "You do not have permission to manage API tokens";
  }
  return null;
}

function toMeta(row: {
  organizationId: string;
  tokenPrefix: string;
  createdBy: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
}): WorkspaceApiTokenMeta {
  return {
    organizationId: row.organizationId,
    tokenPrefix: row.tokenPrefix,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

export type GetApiTokenMetaResult =
  | { success: true; meta: WorkspaceApiTokenMeta | null }
  | { success: false; error: string };

/**
 * Return token status for a workspace. Any member may read; outsiders get
 * "Organization not found". Never returns plaintext.
 */
export async function getWorkspaceApiTokenMeta(input: {
  userId: string;
  organizationId: string;
}): Promise<GetApiTokenMetaResult> {
  const { userId, organizationId } = input;
  const role = await loadCallerRole(db, userId, organizationId);
  if (!role) {
    return { success: false, error: "Organization not found" };
  }

  const [row] = await db
    .select({
      organizationId: workspaceApiToken.organizationId,
      tokenPrefix: workspaceApiToken.tokenPrefix,
      createdBy: workspaceApiToken.createdBy,
      createdAt: workspaceApiToken.createdAt,
      lastUsedAt: workspaceApiToken.lastUsedAt,
    })
    .from(workspaceApiToken)
    .where(eq(workspaceApiToken.organizationId, organizationId))
    .limit(1);

  return { success: true, meta: row ? toMeta(row) : null };
}

/**
 * Create the workspace's API token. Fails if one already exists — use
 * {@link regenerateWorkspaceApiToken} to rotate.
 */
export async function generateWorkspaceApiToken(input: {
  userId: string;
  organizationId: string;
}): Promise<GenerateApiTokenResult> {
  const { userId, organizationId } = input;
  const plaintext = mintApiTokenPlaintext();
  const tokenHash = hashApiToken(plaintext);
  const tokenPrefix = apiTokenDisplayPrefix(plaintext);
  const now = new Date();
  const id = nanoid();

  try {
    const meta = await db.transaction(async (tx) => {
      const permissionError = requireManager(
        await loadCallerRole(tx, userId, organizationId),
      );
      if (permissionError) {
        throw new ApiTokenActionError(permissionError);
      }

      // INSERT … RETURNING always yields the row on success; failures throw.
      const [row] = await tx
        .insert(workspaceApiToken)
        .values({
          id,
          organizationId,
          tokenHash,
          tokenPrefix,
          createdBy: userId,
          createdAt: now,
          lastUsedAt: null,
        })
        .returning({
          organizationId: workspaceApiToken.organizationId,
          tokenPrefix: workspaceApiToken.tokenPrefix,
          createdBy: workspaceApiToken.createdBy,
          createdAt: workspaceApiToken.createdAt,
          lastUsedAt: workspaceApiToken.lastUsedAt,
        });
      return toMeta(row!);
    });

    return { success: true, token: plaintext, meta };
  } catch (error) {
    if (error instanceof ApiTokenActionError) {
      return { success: false, error: error.message };
    }
    if (isSqliteUniqueConstraintError(error)) {
      return {
        success: false,
        error: "An API token already exists; regenerate to replace it",
      };
    }
    throw error;
  }
}

/**
 * Replace the existing token hash atomically so the previous plaintext stops
 * working immediately. Fails if no token exists yet.
 */
export async function regenerateWorkspaceApiToken(input: {
  userId: string;
  organizationId: string;
}): Promise<GenerateApiTokenResult> {
  const { userId, organizationId } = input;
  const plaintext = mintApiTokenPlaintext();
  const tokenHash = hashApiToken(plaintext);
  const tokenPrefix = apiTokenDisplayPrefix(plaintext);
  const now = new Date();

  try {
    const meta = await db.transaction(async (tx) => {
      const permissionError = requireManager(
        await loadCallerRole(tx, userId, organizationId),
      );
      if (permissionError) {
        throw new ApiTokenActionError(permissionError);
      }

      const [row] = await tx
        .update(workspaceApiToken)
        .set({
          tokenHash,
          tokenPrefix,
          createdBy: userId,
          createdAt: now,
          lastUsedAt: null,
        })
        .where(eq(workspaceApiToken.organizationId, organizationId))
        .returning({
          organizationId: workspaceApiToken.organizationId,
          tokenPrefix: workspaceApiToken.tokenPrefix,
          createdBy: workspaceApiToken.createdBy,
          createdAt: workspaceApiToken.createdAt,
          lastUsedAt: workspaceApiToken.lastUsedAt,
        });

      if (!row) {
        throw new ApiTokenActionError(
          "No API token exists; generate one first",
        );
      }
      return toMeta(row);
    });

    return { success: true, token: plaintext, meta };
  } catch (error) {
    if (error instanceof ApiTokenActionError) {
      return { success: false, error: error.message };
    }
    throw error;
  }
}

/** Delete the workspace API token row. */
export async function revokeWorkspaceApiToken(input: {
  userId: string;
  organizationId: string;
}): Promise<RevokeApiTokenResult> {
  const { userId, organizationId } = input;

  try {
    await db.transaction(async (tx) => {
      const permissionError = requireManager(
        await loadCallerRole(tx, userId, organizationId),
      );
      if (permissionError) {
        throw new ApiTokenActionError(permissionError);
      }

      const [row] = await tx
        .delete(workspaceApiToken)
        .where(eq(workspaceApiToken.organizationId, organizationId))
        .returning({ id: workspaceApiToken.id });

      if (!row) {
        throw new ApiTokenActionError("No API token exists");
      }
    });

    return { success: true };
  } catch (error) {
    if (error instanceof ApiTokenActionError) {
      return { success: false, error: error.message };
    }
    throw error;
  }
}

/**
 * Resolve a bearer token to its workspace. Best-effort updates `last_used_at`
 * (throttled) so auth stays a read under write contention.
 * Returns null for missing, wrong, or revoked tokens.
 */
export async function verifyWorkspaceApiToken(
  plaintext: string,
): Promise<VerifyApiTokenResult> {
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    return null;
  }

  const tokenHash = hashApiToken(plaintext);
  const [row] = await db
    .select({
      organizationId: workspaceApiToken.organizationId,
      lastUsedAt: workspaceApiToken.lastUsedAt,
    })
    .from(workspaceApiToken)
    .where(eq(workspaceApiToken.tokenHash, tokenHash))
    .limit(1);

  if (!row) {
    return null;
  }

  const now = Date.now();
  const lastUsedMs = row.lastUsedAt?.getTime() ?? 0;
  if (now - lastUsedMs >= LAST_USED_UPDATE_MIN_MS) {
    try {
      await db
        .update(workspaceApiToken)
        .set({ lastUsedAt: new Date(now) })
        .where(eq(workspaceApiToken.tokenHash, tokenHash));
    } catch (error) {
      if (!isSqliteBusyError(error)) {
        throw error;
      }
    }
  }

  return { organizationId: row.organizationId };
}

/** Skip last_used_at writes when the stamp is fresher than this. */
const LAST_USED_UPDATE_MIN_MS = 60_000;

function isSqliteBusyError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (current == null || typeof current !== "object") {
      return false;
    }
    const e = current as { code?: unknown; message?: unknown };
    if (e.code === "SQLITE_BUSY" || e.code === "SQLITE_BUSY_SNAPSHOT") {
      return true;
    }
    if (typeof e.message === "string" && /database is locked|SQLITE_BUSY/i.test(e.message)) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

class ApiTokenActionError extends Error {}
