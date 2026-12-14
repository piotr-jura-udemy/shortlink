import "server-only";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import {
  getLinkForOrganization,
  getLinksForOrganization,
} from "../links-org";
import type { Link } from "../schema";
import { registerAnalyticsTools } from "./analytics-tools";
import {
  authenticateMcpRequest,
  isMcpAuthSuccess,
} from "./auth";
import { registerLinkManagementTools } from "./link-tools";

export const MCP_SERVER_NAME = "shortlink";
export const MCP_SERVER_VERSION = "0.1.0";

/** Hard cap so agents cannot pull unbounded workspaces in one tool call. */
export const LIST_LINKS_MAX_LIMIT = 100;

export type McpLink = {
  id: string;
  slug: string;
  url: string;
  clicks: number;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
};

export type ListLinksArgs = {
  search?: string;
  limit?: number;
};

export type GetLinkArgs = {
  id: string;
};

export function serializeLink(link: Link): McpLink {
  return {
    id: link.id,
    slug: link.slug,
    url: link.url,
    clicks: link.clicks,
    organizationId: link.organizationId,
    createdAt: link.createdAt.toISOString(),
    updatedAt: link.updatedAt.toISOString(),
  };
}

function applyListLimit(links: Link[], limit: number | undefined): Link[] {
  if (limit === undefined) {
    return links;
  }
  const capped = Math.min(Math.max(0, limit), LIST_LINKS_MAX_LIMIT);
  return links.slice(0, capped);
}

/** Workspace-scoped list used by the `list_links` MCP tool. */
export async function listLinksForMcp(
  organizationId: string,
  args: ListLinksArgs = {},
): Promise<McpLink[]> {
  const rows = await getLinksForOrganization(organizationId, {
    query: args.search,
  });
  return applyListLimit(rows, args.limit).map(serializeLink);
}

/** Workspace-scoped get used by the `get_link` MCP tool. */
export async function getLinkForMcp(
  organizationId: string,
  args: GetLinkArgs,
): Promise<McpLink | null> {
  const link = await getLinkForOrganization(organizationId, args.id);
  return link ? serializeLink(link) : null;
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
 * Stateless MCP server for one workspace. Create a new instance per HTTP request.
 * Organization comes only from verified bearer auth — never from tool arguments.
 */
export function createMcpServer(organizationId: string): McpServer {
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });

  server.registerTool(
    "list_links",
    {
      title: "List links",
      description:
        "List short links in the authenticated workspace. Optional search matches slug or URL; optional limit caps how many rows are returned.",
      inputSchema: {
        search: z
          .string()
          .optional()
          .describe("Case-sensitive substring match against slug or URL"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(LIST_LINKS_MAX_LIMIT)
          .optional()
          .describe(`Max rows to return (1–${LIST_LINKS_MAX_LIMIT})`),
      },
    },
    async ({ search, limit }) => {
      const links = await listLinksForMcp(organizationId, { search, limit });
      return textResult({ links });
    },
  );

  server.registerTool(
    "get_link",
    {
      title: "Get link",
      description:
        "Fetch one short link by id in the authenticated workspace. Returns not found for unknown or cross-workspace ids.",
      inputSchema: {
        id: z.string().min(1).describe("Link id"),
      },
    },
    async ({ id }) => {
      const link = await getLinkForMcp(organizationId, { id });
      if (!link) {
        return errorResult("Link not found");
      }
      return textResult({ link });
    },
  );

  registerLinkManagementTools(server, organizationId);
  registerAnalyticsTools(server, organizationId);

  return server;
}

/**
 * Authenticate the bearer token, then handle a Streamable HTTP MCP request
 * with a fresh server + transport (stateless).
 */
export async function handleMcpHttpRequest(
  request: Request,
): Promise<Response> {
  const auth = await authenticateMcpRequest(request);
  if (!isMcpAuthSuccess(auth)) {
    return auth;
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = createMcpServer(auth.organizationId);
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await transport.close();
    await server.close();
  }
}
