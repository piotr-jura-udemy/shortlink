"use server";

import { revalidatePath } from "next/cache";
import {
  generateWorkspaceApiToken,
  regenerateWorkspaceApiToken,
  revokeWorkspaceApiToken,
  type GenerateApiTokenResult,
  type RevokeApiTokenResult,
} from "./api-tokens";
import {
  serializeApiTokenMeta,
  type SerializedApiTokenMeta,
} from "./api-token-queries";
import { AuthError, requireSession } from "./session";
import { zodErrorMessage } from "./workspace-helpers";
import { z } from "zod";

export type { SerializedApiTokenMeta };

const organizationIdSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
});

export type GenerateApiTokenActionResult =
  | { success: true; token: string; meta: SerializedApiTokenMeta }
  | { success: false; error: string };

function authFailure(error: unknown): { success: false; error: string } {
  if (!(error instanceof AuthError)) {
    throw error;
  }
  return { success: false, error: error.message };
}

function revalidateTokenPaths() {
  revalidatePath("/app");
  revalidatePath("/app/settings");
  revalidatePath("/app/team");
}

export async function generateApiToken(
  input: unknown,
): Promise<GenerateApiTokenActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = organizationIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const result: GenerateApiTokenResult = await generateWorkspaceApiToken({
    userId: session.user.id,
    organizationId: parsed.data.organizationId,
  });
  if (!result.success) {
    return result;
  }

  revalidateTokenPaths();
  return {
    success: true,
    token: result.token,
    meta: serializeApiTokenMeta(result.meta),
  };
}

export async function regenerateApiToken(
  input: unknown,
): Promise<GenerateApiTokenActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = organizationIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const result: GenerateApiTokenResult = await regenerateWorkspaceApiToken({
    userId: session.user.id,
    organizationId: parsed.data.organizationId,
  });
  if (!result.success) {
    return result;
  }

  revalidateTokenPaths();
  return {
    success: true,
    token: result.token,
    meta: serializeApiTokenMeta(result.meta),
  };
}

export async function revokeApiToken(
  input: unknown,
): Promise<RevokeApiTokenResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = organizationIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const result = await revokeWorkspaceApiToken({
    userId: session.user.id,
    organizationId: parsed.data.organizationId,
  });
  if (!result.success) {
    return result;
  }

  revalidateTokenPaths();
  return { success: true };
}
