import "server-only";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getLinkClicksForOrganization,
  getTopLinksForOrganization,
  getWorkspaceClickSummary,
  TOP_LINKS_MAX_LIMIT,
} from "../analytics";

type McpToolResult = {
  isError?: true;
  content: Array<{ type: "text"; text: string }>;
};

function textResult(payload: unknown): McpToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload),
      },
    ],
  };
}

function errorResult(message: string): McpToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: message,
      },
    ],
  };
}

/** Workspace-scoped click total used by the `get_link_clicks` MCP tool. */
export async function getLinkClicksForMcp(
  organizationId: string,
  id: string,
): Promise<McpToolResult> {
  const link = await getLinkClicksForOrganization(organizationId, id);
  if (!link) {
    return errorResult("Link not found");
  }
  return textResult({ link });
}

/** Workspace-scoped totals used by the `workspace_click_summary` MCP tool. */
export async function workspaceClickSummaryForMcp(
  organizationId: string,
): Promise<McpToolResult> {
  const summary = await getWorkspaceClickSummary(organizationId);
  return textResult({ summary });
}

/** Workspace-scoped ranking used by the `top_links` MCP tool. */
export async function topLinksForMcp(
  organizationId: string,
  limit?: number,
): Promise<McpToolResult> {
  const links = await getTopLinksForOrganization(organizationId, limit);
  return textResult({ links });
}

/**
 * Register click-total tools. `organizationId` comes from verified bearer auth,
 * never from tool arguments.
 */
export function registerAnalyticsTools(
  server: McpServer,
  organizationId: string,
): void {
  server.registerTool(
    "get_link_clicks",
    {
      title: "Get link clicks",
      description:
        "Return the click total for one short link in the authenticated workspace. Unknown ids and links in other workspaces are not found. A link with no clicks returns zero.",
      inputSchema: {
        id: z.string().min(1).describe("Link id"),
      },
    },
    async ({ id }) => getLinkClicksForMcp(organizationId, id),
  );

  server.registerTool(
    "workspace_click_summary",
    {
      title: "Workspace click summary",
      description:
        "Return how many short links the authenticated workspace has and the sum of their click totals.",
      inputSchema: {},
    },
    async () => workspaceClickSummaryForMcp(organizationId),
  );

  server.registerTool(
    "top_links",
    {
      title: "Top links",
      description:
        "Return short links in the authenticated workspace ordered by click total, highest first. Ties break by link id. Optional limit caps the rows.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(TOP_LINKS_MAX_LIMIT)
          .optional()
          .describe(
            `Max rows to return (1–${TOP_LINKS_MAX_LIMIT}). Omit to use that cap.`,
          ),
      },
    },
    async ({ limit }) => topLinksForMcp(organizationId, limit),
  );
}
