import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

// One definition of the notebook tools, shared by the stdio adapter (mcp.mjs)
// and the remote Streamable HTTP endpoint (server.mjs, /mcp). Each transport
// supplies a backend; the backend decides how the operation runs and who the
// caller is. Tool names, schemas, annotations and result shapes stay identical.

/** Scopes a tool needs before it may run. Tools not listed are public reads. */
export const TOOL_SCOPES = Object.freeze({ create_item: ["items:write"] });

/**
 * An outcome is `{ ok: true, body }` or `{ ok: false, body: problem }`.
 * Business failures (401/403/404/409/422...) become tool results with
 * `isError: true`, never protocol errors, so the agent can read `next_steps`.
 */
export function toToolResult({ ok, body }) {
  return {
    isError: !ok,
    content: [{ type: "text", text: JSON.stringify(body) }],
    structuredContent: ok ? { result: body } : { problem: body },
  };
}

/**
 * @param {{
 *   list(): Promise<{ok: boolean, body: unknown}>,
 *   get(id: string): Promise<{ok: boolean, body: unknown}>,
 *   create(input: {title: string, body: string, idempotency_key: string}): Promise<{ok: boolean, body: unknown}>,
 * }} backend
 */
export function createNotebookMcpServer(backend) {
  const server = new McpServer({
    name: "reference-notebook",
    version: "0.1.0",
  });
  server.registerTool(
    "list_items",
    {
      description: "List public notebook items. No credential required.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => toToolResult(await backend.list()),
  );
  server.registerTool(
    "get_item",
    {
      description: "Read a public notebook item by stable ID.",
      inputSchema: { id: z.string().regex(/^[A-Za-z0-9-]+$/) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => toToolResult(await backend.get(id)),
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
    async ({ title, body, idempotency_key }) =>
      toToolResult(await backend.create({ title, body, idempotency_key })),
  );
  return server;
}
