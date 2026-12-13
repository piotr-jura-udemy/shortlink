import { beforeEach, describe, expect, it, vi } from "vitest";

const { handleMcpHttpRequest } = vi.hoisted(() => ({
  handleMcpHttpRequest: vi.fn(async (_request: Request) =>
    new Response("ok", { status: 200 }),
  ),
}));

vi.mock("@/lib/mcp/server", () => ({
  handleMcpHttpRequest,
}));

describe("app/api/mcp/route", () => {
  beforeEach(() => {
    handleMcpHttpRequest.mockClear();
  });

  it("forwards GET, POST, and DELETE to handleMcpHttpRequest", async () => {
    const { GET, POST, DELETE } = await import("./route");
    const getReq = new Request("http://localhost:3000/api/mcp", { method: "GET" });
    const postReq = new Request("http://localhost:3000/api/mcp", { method: "POST" });
    const deleteReq = new Request("http://localhost:3000/api/mcp", {
      method: "DELETE",
    });

    await expect(GET(getReq)).resolves.toBeInstanceOf(Response);
    await expect(POST(postReq)).resolves.toBeInstanceOf(Response);
    await expect(DELETE(deleteReq)).resolves.toBeInstanceOf(Response);

    expect(handleMcpHttpRequest).toHaveBeenCalledTimes(3);
    expect(handleMcpHttpRequest).toHaveBeenNthCalledWith(1, getReq);
    expect(handleMcpHttpRequest).toHaveBeenNthCalledWith(2, postReq);
    expect(handleMcpHttpRequest).toHaveBeenNthCalledWith(3, deleteReq);
  });
});