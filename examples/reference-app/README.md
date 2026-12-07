# Executable reference notebook

A small local teaching app—not a production starter with solved authentication, storage or hosted MCP deployment. All items are public. Use synthetic data only. Node 22+; run commands from the repository root.

## Start

```sh
npm ci
npm run demo
```

Open `http://127.0.0.1:3000`. The remote MCP endpoint is `http://127.0.0.1:3000/mcp`. HTML contains the item list and detail content without JS. Public JSON reads work immediately; writes are disabled until configured.

To exercise writes, set `DEMO_WRITE_TOKEN` to a disposable local-only value before starting. Set a different `DEMO_READ_TOKEN` to exercise 403 responses. Keep them out of commits, screenshots and shared reports. The browser's HTML form accepts the local write token; the API uses `Authorization: Bearer ...`. There are no cookies, sessions or a production OAuth implementation. There is no authorization server; see [Remote MCP](#remote-mcp-streamable-http-at-mcp).

### API

- `GET /api/items` → bounded public list.
- `GET /api/items/:id` → public detail or 404 problem.
- `POST /api/items` → `{ "title": "Synthetic item", "body": "Example" }`, bearer write token and stable `Idempotency-Key` header.
- Same key + same content returns the original item (200). The same key with different content returns 422 `idempotency_key_reused`; a missing or malformed key returns 400 `idempotency_key_required`. These follow [draft-ietf-httpapi-idempotency-key-header-09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header) §2.7. The draft's 409 (request still in flight) cannot happen in this synchronous in-process demo, so 409 here only means `demo_capacity`. Restart forgets all receipts and user-created items.
- Missing credential → 401; read credential → 403 with scope/next steps; bad fields → 422; oversized body → 413.
- Discovery: `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/agents`, `/openapi.json`, `/.well-known/oauth-protected-resource/mcp`.

The form uses `POST /items` and shares the same creation/validation/authorization logic as the API. It redirects to a durable-in-process detail URL on success. HTML interpolations are escaped.

## MCP

Both MCP surfaces register the same tools from one module, [`tools.mjs`](tools.mjs): names, schemas, annotations and result shapes cannot drift apart. Each surface supplies its own backend.

### Remote MCP: Streamable HTTP at `/mcp`

`server.mjs` mounts the official SDK's `StreamableHTTPServerTransport` at `/mcp` in stateless mode (a fresh SDK server and transport per POST, JSON responses, no sessions). Point a Streamable HTTP client at `http://127.0.0.1:3000/mcp`.

| Request                                                            | Result                                                                                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialize`, `tools/list`, `list_items`, `get_item` with no token | Works anonymously                                                                                                                                                   |
| `create_item` with no token                                        | HTTP 401, `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp", scope="items:write"`, problem details body. Nothing is written. |
| Any request with an unknown token                                  | HTTP 401 `error="invalid_token"` with `resource_metadata` (SDK `requireBearerAuth`)                                                                                 |
| `create_item` with the read token                                  | HTTP 403 `error="insufficient_scope", scope="items:write"` with `resource_metadata`: the MCP spec's step-up challenge                                               |
| `create_item` with the write token                                 | Tool result with the created item; replay with the same key returns the same item                                                                                   |
| Business failure (400/404/409/422)                                 | Tool result with `isError: true` and the same problem details as the API                                                                                            |
| Foreign `Origin` / non-loopback `Host`                             | HTTP 403 JSON-RPC error (DNS-rebinding defence)                                                                                                                     |
| GET/DELETE, body over 16 KiB, invalid JSON                         | 405 / 413 / 400                                                                                                                                                     |

`GET /.well-known/oauth-protected-resource/mcp` (and the root fallback `/.well-known/oauth-protected-resource`) returns the RFC 9728 document: `resource` is the `/mcp` URL, `scopes_supported` is `["items:write"]`, and `authorization_servers` is a **placeholder** (`https://auth.example.com`, override with `DEMO_AUTHORIZATION_SERVER`).

**This demo has no authorization server.** Tokens are the same local demo tokens as the API, checked by a demo verifier in the SDK's `OAuthTokenVerifier` shape. A client that follows the placeholder will fail at authorization-server discovery; that is expected. A production deployment points `authorization_servers` at a real OAuth 2.1 authorization server, validates issuer, expiry and audience (RFC 8707 `resource`) on every request, issues short-lived tokens after user consent, and never accepts static secrets. See [docs/06 · Delegated auth](../../docs/06-delegated-auth.md).

The remote tools call the same in-process service functions as the API, as the token's principal; they never forward the inbound token to another service (the MCP spec forbids token passthrough). The tool handlers re-check scopes, so a request that slipped past the HTTP gate would still get a 403 tool result.

Which SDK helpers are used: `StreamableHTTPServerTransport`, `requireBearerAuth` (invalid token and insufficient-scope challenges), `InvalidTokenError`, `localhostHostValidation` (Host check) and `CallToolRequestSchema` (deciding which scopes a request needs). The SDK auth middlewares are Express-style; `server.mjs` runs them on plain Node responses through a small shim rather than adding Express as a direct dependency. Two things are written by hand: the exact-match `Origin` check (the SDK's transport option for it is deprecated in favour of external middleware), and the 401 for a request with _no_ credential, because RFC 6750 §3.1 says that challenge should not carry an error code and the SDK middleware always adds `error="invalid_token"`.

**Protocol version.** The pinned SDK 1.32.2 implements MCP protocol **2025-11-25** (`initialize` handshake, Streamable HTTP as defined in that revision). The tests prove interoperability with that SDK's own client only. The current spec revision, 2026-07-28, makes Streamable HTTP stateless at the protocol level: no `initialize` (clients use `server/discover`), required `Mcp-Method`/`Mcp-Name` request headers that servers must validate against the body, and no GET stream or sessions. This example does not implement 2026-07-28; move to an SDK release that does rather than hand-rolling it.

### Local stdio adapter over HTTP

The adapter uses the official TypeScript SDK's stdio transport. Set `DEMO_API_URL` to the local API origin and optionally `DEMO_TOKEN` to the write/read token. Start using `node examples/reference-app/mcp.mjs` as your client's stdio command. `npm run mcp` is useful for manual launch, but clients should launch Node directly so npm banners cannot contaminate the protocol stream.

Example client configuration (shape depends on your client):

```json
{
  "mcpServers": {
    "reference-notebook": {
      "command": "node",
      "args": [
        "/absolute/path/agent-ready-playbook/examples/reference-app/mcp.mjs"
      ],
      "env": { "DEMO_API_URL": "http://127.0.0.1:3000" }
    }
  }
}
```

Use your client's secure environment/secret mechanism for `DEMO_TOKEN`; don't paste credentials into shared configuration examples.

| Capability         | HTML               | API                  | MCP           |
| ------------------ | ------------------ | -------------------- | ------------- |
| List               | `/`                | `GET /api/items`     | `list_items`  |
| Read               | `/items/:id`       | `GET /api/items/:id` | `get_item`    |
| Create public item | `POST /items` form | `POST /api/items`    | `create_item` |

Tests connect in-memory SDK transports, a launched stdio child client and a real `StreamableHTTPClientTransport` against `/mcp`; tool calls go through actual HTTP. They also run the SDK's client-side `discoverOAuthProtectedResourceMetadata` against the metadata document. The pinned SDK 1.32.2 advertises protocol 2025-11-25 as its latest supported revision. The tests do **not** establish support for revision 2026-07-28, for third-party MCP clients, or for a full OAuth authorization-code flow (there is no authorization server to run one against).

## Observability

The server logs structured completion events to stdout. Only allowlisted agent families are classified from User-Agent, and verification remains `unknown`. Tokens, request bodies, raw user agents, URLs/queries and user data are excluded. API/MCP errors retain an API request ID. There is no external collector, long-term retention, edge verification or browser analytics.

## Deliberate limits

- Local loopback binding, volatile memory, one synthetic writer/reader, no tenants or real users.
- Maximum 100 items / 200 receipt slots; no eviction, persistence or cross-process transaction guarantees.
- No production rate limiter, durable jobs, pagination beyond the bounded list, account/billing/upload flows, authorization server, token issuance/revocation or edge telemetry.
- `/mcp` validates Origin and Host for loopback only; there is no TLS. Do not expose it beyond 127.0.0.1.
- Body size capped at 16 KiB; the server does not model every hostile-internet operational limit.

Before adapting for production, implement your real delegated identity, durable atomic idempotency, data policy, tenant checks, HTTPS, storage and operational limits. Expand the capability matrix and tests to cover the actual product. Do not deploy this demo unchanged as a customer-facing service.
