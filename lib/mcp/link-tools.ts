import "server-only";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  createLinkSchema,
  updateLinkSchema,
} from "../link-schemas";
import {
  createLinkForOrganization,
  deleteLinkForOrganization,
  updateLinkForOrganization,
  type ActionResult,
} from "../links-org";
import { serializeLink, type SerializedLink } from "../serialize";

/**
 * Create, update, and delete for one workspace.
 * `organizationId` comes from the verified bearer token, never from tool arguments.
 * Payloads are checked with `createLinkSchema` / `updateLinkSchema`.
 * Slug conflicts and unknown ids are tool errors.
 */

type McpLinkMutationResult =
  | { success: true; link: SerializedLink }
  | { success: false; error: string };

type McpLinkDeleteResult =
  | { success: true; id: string }
  | { success: false; error: string };

function mutationResult(result: ActionResult): McpLinkMutationResult {
  if (!result.success) {
    return result;
  }
  return { success: true, link: serializeLink(result.link) };
}

export async function createLinkForMcp(
  organizationId: string,
  input: unknown,
): Promise<McpLinkMutationResult> {
  return mutationResult(
    await createLinkForOrganization(organizationId, input),
  );
}

export async function updateLinkForMcp(
  organizationId: string,
  input: unknown,
): Promise<McpLinkMutationResult> {
  return mutationResult(
    await updateLinkForOrganization(organizationId, input),
  );
}

export async function deleteLinkForMcp(
  organizationId: string,
  id: string,
): Promise<McpLinkDeleteResult> {
  const result = await deleteLinkForOrganization(organizationId, id);
  if (!result.success) {
    return result;
  }
  return { success: true, id };
}

function textResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload),
      },
    ],
  };
}

function errorResult(message: string) {
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: message,
      },
    ],
  };
}

/**
 * Registers create_link, update_link, and delete_link on a workspace MCP server.
 * Input schemas are the existing link Zod schemas (field descriptions added for agents).
 */
export function registerLinkManagementTools(
  server: McpServer,
  organizationId: string,
): void {
  const createInput = createLinkSchema.extend({
    url: createLinkSchema.shape.url.describe("Destination http(s) URL"),
    slug: createLinkSchema.shape.slug.describe(
      "Optional custom slug. Letters, numbers, hyphens, and underscores",
    ),
  });
  const updateInput = updateLinkSchema.extend({
    id: updateLinkSchema.shape.id.describe("Link id"),
    url: updateLinkSchema.shape.url.describe("Destination http(s) URL"),
    slug: updateLinkSchema.shape.slug.describe(
      "Slug. Letters, numbers, hyphens, and underscores",
    ),
  });
  const deleteInput = z.object({
    id: updateLinkSchema.shape.id.describe("Link id"),
  });

  server.registerTool(
    "create_link",
    {
      title: "Create link",
      description:
        "Create a short link in the authenticated workspace. Omit the slug to generate one. Invalid input and slug conflicts return an error.",
      inputSchema: createInput,
    },
    async (args) => {
      const result = await createLinkForMcp(organizationId, args);
      if (!result.success) {
        return errorResult(result.error);
      }
      return textResult({ link: result.link });
    },
  );

  server.registerTool(
    "update_link",
    {
      title: "Update link",
      description:
        "Update the URL and slug of a short link in the authenticated workspace. Unknown ids and other workspaces return not found. Invalid input and slug conflicts return an error.",
      inputSchema: updateInput,
    },
    async (args) => {
      const result = await updateLinkForMcp(organizationId, args);
      if (!result.success) {
        return errorResult(result.error);
      }
      return textResult({ link: result.link });
    },
  );

  server.registerTool(
    "delete_link",
    {
      title: "Delete link",
      description:
        "Delete a short link by id in the authenticated workspace. Unknown ids and other workspaces return not found.",
      inputSchema: deleteInput,
    },
    async ({ id }) => {
      const result = await deleteLinkForMcp(organizationId, id);
      if (!result.success) {
        return errorResult(result.error);
      }
      return textResult({ deleted: true, id: result.id });
    },
  );
}
