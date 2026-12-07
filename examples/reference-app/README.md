# Executable reference notebook

A small local teaching app—not a production starter with solved authentication, storage or remote MCP deployment. All items are public. Use synthetic data only. Node 22+; run commands from the repository root.

## Start

```sh
npm ci
npm run demo
```

Open `http://127.0.0.1:3000`. HTML contains the item list and detail content without JS. Public JSON reads work immediately; writes are disabled until configured.

To exercise writes, set `DEMO_WRITE_TOKEN` to a disposable local-only value before starting. Set a different `DEMO_READ_TOKEN` to exercise 403 responses. Keep them out of commits, screenshots and shared reports. The browser's HTML form accepts the local write token; the API uses `Authorization: Bearer ...`. There are no cookies, sessions or a production OAuth implementation.

### API

- `GET /api/items` → bounded public list.
- `GET /api/items/:id` → public detail or 404 problem.
- `POST /api/items` → `{ "title": "Synthetic item", "body": "Example" }`, bearer write token and stable `Idempotency-Key` header.
- Same key + same content returns the original item; different content returns 409. Restart forgets all receipts and user-created items.
- Missing credential → 401; read credential → 403 with scope/next steps; bad fields → 422; oversized body → 413.
- Discovery: `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/agents`, `/openapi.json`.

The form uses `POST /items` and shares the same creation/validation/authorization logic as the API. It redirects to a durable-in-process detail URL on success. HTML interpolations are escaped.

## MCP: a real adapter over HTTP

The adapter uses the official TypeScript SDK's stdio transport. Set `DEMO_API_URL` to the local API origin and optionally `DEMO_TOKEN` to the write/read token. Start using `node examples/reference-app/mcp.mjs` as your client's stdio command. `npm run mcp` is useful for manual launch, but clients should launch Node directly so npm banners cannot contaminate the protocol stream.

Example client configuration (shape depends on your client):

```json
{
  "mcpServers": {
    "reference-notebook": {
      "command": "node",
      "args": ["/absolute/path/agent-ready-playbook/examples/reference-app/mcp.mjs"],
      "env": {"DEMO_API_URL": "http://127.0.0.1:3000"}
    }
  }
}
```

Use your client's secure environment/secret mechanism for `DEMO_TOKEN`; don't paste credentials into shared configuration examples.

| Capability | HTML | API | MCP |
|---|---|---|---|
| List | `/` | `GET /api/items` | `list_items` |
| Read | `/items/:id` | `GET /api/items/:id` | `get_item` |
| Create public item | `POST /items` form | `POST /api/items` | `create_item` |

Tests connect both in-memory SDK transports and a launched stdio child client; tool calls go through actual HTTP. The pinned SDK 1.32.2 advertises protocol 2025-11-25 as its latest supported revision. The tests do **not** establish support for revision 2026-07-28 or remote OAuth/Streamable HTTP. No `/mcp` HTTP endpoint is provided.

## Observability

The server logs structured completion events to stdout. Only allowlisted agent families are classified from User-Agent, and verification remains `unknown`. Tokens, request bodies, raw user agents, URLs/queries and user data are excluded. API/MCP errors retain an API request ID. There is no external collector, long-term retention, edge verification or browser analytics.

## Deliberate limits

- Local loopback binding, volatile memory, one synthetic writer/reader, no tenants or real users.
- Maximum 100 items / 200 receipt slots; no eviction, persistence or cross-process transaction guarantees.
- No production rate limiter, durable jobs, pagination beyond the bounded list, account/billing/upload flows, remote OAuth or edge telemetry.
- Body size capped at 16 KiB; the server does not model every hostile-internet operational limit.

Before adapting for production, implement your real delegated identity, durable atomic idempotency, data policy, tenant checks, HTTPS, storage and operational limits. Expand the capability matrix and tests to cover the actual product. Do not deploy this demo unchanged as a customer-facing service.
