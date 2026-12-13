import { handleMcpHttpRequest } from "@/lib/mcp/server";

/**
 * Stateless MCP Streamable HTTP endpoint.
 * Auth is bearer-token only (see lib/mcp/auth.ts); keep this path outside
 * the session-cookie matcher in proxy.ts.
 */
export async function GET(request: Request): Promise<Response> {
  return handleMcpHttpRequest(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleMcpHttpRequest(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handleMcpHttpRequest(request);
}
