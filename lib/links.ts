"use server";

import { revalidatePath } from "next/cache";
import {
  createLinkForOrganization,
  deleteLinkForOrganization,
  getLinksForOrganization,
  updateLinkForOrganization,
  type ActionResult,
  type GetLinksOptions,
} from "./links-org";
import { AuthError, requireActiveOrganization } from "./session";
import type { Link } from "./schema";

export type { ActionResult, GetLinksOptions };

function authFailure(error: unknown): ActionResult {
  if (error instanceof AuthError) {
    return { success: false, error: error.message };
  }
  throw error;
}

function revalidateLinkPaths() {
  revalidatePath("/");
  revalidatePath("/app");
}

export async function getLinks(options?: GetLinksOptions): Promise<Link[]> {
  const { organizationId } = await requireActiveOrganization();
  return getLinksForOrganization(organizationId, options);
}

export async function createLink(input: unknown): Promise<ActionResult> {
  let organizationId: string;
  try {
    ({ organizationId } = await requireActiveOrganization());
  } catch (error) {
    return authFailure(error);
  }

  const result = await createLinkForOrganization(organizationId, input);
  if (result.success) {
    revalidateLinkPaths();
  }
  return result;
}

export async function updateLink(input: unknown): Promise<ActionResult> {
  let organizationId: string;
  try {
    ({ organizationId } = await requireActiveOrganization());
  } catch (error) {
    return authFailure(error);
  }

  const result = await updateLinkForOrganization(organizationId, input);
  if (result.success) {
    revalidateLinkPaths();
  }
  return result;
}

export async function deleteLink(
  id: string,
): Promise<{ success: true } | { success: false; error: string }> {
  let organizationId: string;
  try {
    ({ organizationId } = await requireActiveOrganization());
  } catch (error) {
    if (error instanceof AuthError) {
      return { success: false, error: error.message };
    }
    throw error;
  }

  const result = await deleteLinkForOrganization(organizationId, id);
  if (result.success) {
    revalidateLinkPaths();
  }
  return result;
}
