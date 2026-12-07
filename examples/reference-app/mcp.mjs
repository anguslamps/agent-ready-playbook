import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { pathToFileURL } from "node:url";

export function createMcp({
  baseUrl = "http://127.0.0.1:3000",
  token = "",
} = {}) {
  const origin = new URL(baseUrl);
  if (
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== "/" ||
    !["http:", "https:"].includes(origin.protocol)
  )
    throw new Error(
      "Use an HTTP(S) origin without credentials, path, query or fragment.",
    );
  if (
    origin.protocol === "http:" &&
    !["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)
  )
    throw new Error("Use HTTPS except for a loopback demo.");
  const server = new McpServer({
    name: "reference-notebook",
    version: "0.1.0",
  });
  const call = async (path, options = {}) => {
    try {
      const response = await fetch(new URL(path, origin), {
        ...options,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          Accept: "application/json",
          "User-Agent": "agent-ready-reference-mcp/0.1",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...options.headers,
        },
      });
      const body = await response.json();
      return {
        isError: !response.ok,
        content: [{ type: "text", text: JSON.stringify(body) }],
        structuredContent: response.ok ? { result: body } : { problem: body },
      };
    } catch {
      const problem = {
        code: "api_unavailable",
        retryable: false,
        next_steps: [
          {
            action: "inspect_connection",
            description:
              "Check the API origin and operation status before retrying a write.",
          },
        ],
      };
      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(problem) }],
        structuredContent: { problem },
      };
    }
  };
  server.registerTool(
    "list_items",
    {
      description: "List public notebook items. No credential required.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => call("/api/items"),
  );
  server.registerTool(
    "get_item",
    {
      description: "Read a public notebook item by stable ID.",
      inputSchema: { id: z.string().regex(/^[A-Za-z0-9-]+$/) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) => call(`/api/items/${encodeURIComponent(id)}`),
  );
  server.registerTool(
    "create_item",
    {
      description:
        "Create a PUBLIC item using items:write. Supply a stable idempotency key; reuse that key only for the same content. No production/private data.",
      inputSchema: {
        title: z.string().min(1).max(120),
        body: z.string().min(1).max(2000),
        idempotency_key: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ title, body, idempotency_key }) =>
      call("/api/items", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotency_key,
        },
        body: JSON.stringify({ title, body }),
      }),
  );
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await createMcp({
    baseUrl: process.env.DEMO_API_URL,
    token: process.env.DEMO_TOKEN,
  }).connect(new StdioServerTransport());
}
