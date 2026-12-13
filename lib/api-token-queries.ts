import "server-only";

import {
  getWorkspaceApiTokenMeta,
  type WorkspaceApiTokenMeta,
} from "./api-tokens";
import { AuthError, requireSession } from "./session";
import { zodErrorMessage } from "./workspace-helpers";
import { z } from "zod";

const organizationIdSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
});

export type SerializedApiTokenMeta = {
  organizationId: string;
  tokenPrefix: string;
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type GetApiTokenStatusResult =
  | { success: true; meta: SerializedApiTokenMeta | null }
  | { success: false; error: string };

export function serializeApiTokenMeta(
  meta: WorkspaceApiTokenMeta,
): SerializedApiTokenMeta {
  return {
    organizationId: meta.organizationId,
    tokenPrefix: meta.tokenPrefix,
    createdBy: meta.createdBy,
    createdAt: meta.createdAt.toISOString(),
    lastUsedAt: meta.lastUsedAt ? meta.lastUsedAt.toISOString() : null,
  };
}

export async function getApiTokenStatus(
  input: unknown,
): Promise<GetApiTokenStatusResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (!(error instanceof AuthError)) {
      throw error;
    }
    return { success: false, error: error.message };
  }

  const parsed = organizationIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const result = await getWorkspaceApiTokenMeta({
    userId: session.user.id,
    organizationId: parsed.data.organizationId,
  });
  if (!result.success) {
    return result;
  }
  return {
    success: true,
    meta: result.meta ? serializeApiTokenMeta(result.meta) : null,
  };
}
