import "server-only";

import { verifyWorkspaceApiToken } from "../api-tokens";

export const MCP_WWW_AUTHENTICATE =
  'Bearer realm="mcp", error="invalid_token"';

export const MCP_WWW_AUTHENTICATE_MISSING =
  'Bearer realm="mcp", error="invalid_request"';

export type McpAuthSuccess = {
  organizationId: string;
};

/**
 * Parse a raw Authorization header value (`Bearer <token>`).
 * Callers must pass a real string — RegExp.exec coerces null to `"null"`.
 */
export function parseBearerAuthorization(header: string): string | null {
  // Throws on null/undefined so a deleted extractBearerToken null-guard
  // cannot hide behind RegExp.exec's ToString coercion.
  if (typeof header !== "string") {
    throw new TypeError("Bearer authorization header must be a string");
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match?.[1]) {
    return null;
  }
  return match[1];
}

/**
 * Pull the raw bearer secret from `Authorization: Bearer <token>`.
 * Returns null when the header is missing, malformed, or empty.
 *
 * Note: the Fetch `Headers` API already strips leading/trailing HTTP
 * whitespace from header values.
 */
export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (header == null) {
    return null;
  }
  return parseBearerAuthorization(header);
}

/** Build a 401 MCP auth failure. `missing` selects the WWW-Authenticate error. */
export function unauthorizedMcpResponse(missing = false): Response {
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": missing
        ? MCP_WWW_AUTHENTICATE_MISSING
        : MCP_WWW_AUTHENTICATE,
    },
  });
}

/**
 * Resolve the MCP caller's workspace from the bearer token.
 * On success, `verifyWorkspaceApiToken` may refresh `last_used_at`.
 */
export async function authenticateMcpRequest(
  request: Request,
): Promise<McpAuthSuccess | Response> {
  const token = extractBearerToken(request);
  if (!token) {
    return unauthorizedMcpResponse(true);
  }

  const verified = await verifyWorkspaceApiToken(token);
  if (!verified) {
    return unauthorizedMcpResponse(false);
  }

  return { organizationId: verified.organizationId };
}

export function isMcpAuthSuccess(
  result: McpAuthSuccess | Response,
): result is McpAuthSuccess {
  return !(result instanceof Response);
}
