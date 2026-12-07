import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { createNotebookMcpServer } from "./tools.mjs";

// Local stdio adapter. Per the MCP authorization spec, stdio servers take
// credentials from the environment rather than running OAuth. The remote
// Streamable HTTP endpoint with bearer-token discovery lives at /mcp on
// server.mjs and shares the same tool definitions (tools.mjs).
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
      return { ok: response.ok, body: await response.json() };
    } catch {
      return {
        ok: false,
        body: {
          code: "api_unavailable",
          retryable: false,
          next_steps: [
            {
              action: "inspect_connection",
              description:
                "Check the API origin and operation status before retrying a write.",
            },
          ],
        },
      };
    }
  };
  return createNotebookMcpServer({
    list: () => call("/api/items"),
    get: (id) => call(`/api/items/${encodeURIComponent(id)}`),
    create: ({ title, body, idempotency_key }) =>
      call("/api/items", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotency_key,
        },
        body: JSON.stringify({ title, body }),
      }),
  });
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
