# 03 · Errors an agent can recover from

## An error is part of the interface

A useful failure answers: what happened, whether it is safe to retry, what input/permission is missing, and what to do next. A raw `403`, a login page in a JSON response, or `{ "error": "failed" }` forces guessing. Guessing is particularly bad when retries can charge a card, send a message or duplicate a job.

Use a stable machine code plus a human-readable explanation. Keep recovery guidance concrete and bounded. “Ask the owner for the `projects:write` scope” is actionable; “try harder” is not.

## Choose status by cause

| Status | Typical cause | Useful recovery |
|---|---|---|
| 400 / 422 | Malformed request / invalid fields | Name safe field paths, constraints, example |
| 401 | Missing/expired/invalid authentication | A `WWW-Authenticate` challenge is required (RFC 9110 §15.5.2); link the auth docs |
| 403 | Authenticated but not permitted; or a policy denial | Required scope/role or approved support route |
| 404 | Resource absent or deliberately concealed | Correct identifier/list route; don't reveal private existence |
| 409 / 412 / 428 | Conflict or in-flight duplicate / stale `If-Match` / precondition required | Read current state, resend with a fresh validator, or start a new intentional operation |
| 429 | Rate/quota limit (RFC 6585) | `Retry-After`; optionally the draft `RateLimit` fields |
| 503 | Temporary upstream/service failure | `Retry-After` when known; bounded retry only if safe; status/result lookup for writes |

A 403 is not always missing scope: it may be invalid Origin, tenant policy, a disabled feature or an edge firewall. Preserve that distinction. Do not reveal whether someone else's private resource exists simply to make the error more informative.

## HTTP representation

[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) supplies the problem-details envelope (it obsoletes RFC 7807). Our `code`, `retryable`, `required_scopes` and `next_steps` fields are **application extensions**, not standardized names. RFC 9457 allows extension members and says consumers should not parse `detail` for information, so put anything an agent must act on in extension fields.

```http
HTTP/1.1 403 Forbidden
Content-Type: application/problem+json
WWW-Authenticate: Bearer error="insufficient_scope", scope="items:write"
Cache-Control: no-store
X-Request-Id: req_example
```

```json
{
  "type": "https://example.com/problems/insufficient-scope",
  "title": "Write permission required",
  "status": 403,
  "detail": "This client cannot create items.",
  "instance": "urn:request:req_example",
  "code": "insufficient_scope",
  "retryable": false,
  "required_scopes": ["items:write"],
  "next_steps": [
    {"action": "reauthorize", "description": "Ask the resource owner to grant items:write.", "url": "https://example.com/docs/auth"}
  ]
}
```

Use the bearer challenge only when bearer semantics apply. A missing credential shouldn't be mislabeled as insufficient scope. The envelope's `status` is advisory under RFC 9457; keep it equal to the HTTP status. For an `https` problem type, dereferencing it should give human-readable documentation, so don't leave dead links. RFC 9457 also says clients should not fetch type URIs automatically: an agent should treat `type` as an identifier first.

A protected resource that publishes OAuth Protected Resource Metadata ([RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html)) can add `resource_metadata="https://example.com/.well-known/oauth-protected-resource"` to its `401` and `403` bearer challenges, so a client can find the authorization server. MCP's authorization spec requires that metadata for protected remote servers.

Use `instance`/request IDs for correlation rather than logging the entire request. Do not emit access tokens, raw SQL, stack traces, secret policy internals, private object names or another user's data. Validate next-step URLs; error text is data, not an instruction to an agent to run a command or disclose credentials.

## MCP has two failure layers

Distinguish protocol errors from tool execution errors. In the 2026-07-28 spec, protocol errors are an unknown tool, a request that fails the `tools/call` schema, or a server fault; they are JSON-RPC errors (unknown tool is `-32602`). Execution errors cover API failures, business-rule failures and **input validation errors** such as a date in the wrong format: return them as a tool result with `isError: true` and actionable text, because clients should pass those to the model so it can correct itself. Do not turn a declined business operation into a success-looking receipt or an unhandled transport disconnect.

The reference adapter preserves the API problem under a structured `problem` field and returns a textual summary for clients that primarily read text. That envelope is our example contract. Match schemas and error conventions to the SDK/protocol version you deploy.

For remote MCP, transport authentication can fail before tool dispatch. The spec requires `401` for missing, invalid or expired tokens and recommends `403` with `error="insufficient_scope"` and the required scopes for step-up. Version and header problems also fail at HTTP level in 2026-07-28: `400` with an `UnsupportedProtocolVersion` or `HeaderMismatch` (`-32020`) JSON-RPC error. Document these separately from tool results. Don't wrap a transport auth failure as a misleading successful tool call.

## Retry policy

Make retryability operation-aware. A client may retry a read after temporary failure with backoff and jitter. A write with an unknown outcome should query its operation receipt or retry with the **same** idempotency key. A new key may cause a second effect. Validation, denied scope and stale quote failures need changed state/authority, not blind repetition.

State the retry window and upper bounds. Don't promise retry times you can't control. `Retry-After` takes either seconds or an HTTP date ([RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after)); send it with `429` and, when you know, with `503`. Preserve rate-limit headers through gateways and adapters. A tool can expose `retry_after_seconds` as an explicit extension, but it should agree with server behavior.

The IETF RateLimit draft (draft-ietf-httpapi-ratelimit-headers-12, not an RFC) adds two response fields:

```http
RateLimit-Policy: "default";q=100;w=60
RateLimit: "default";a=0;w=12
Retry-After: 12
```

`q` is the quota and `w` the window in seconds; `a` is the quota still available. If both are present, the draft says `Retry-After` takes precedence. The draft also proposes problem types such as `quota-exceeded`; treat their URIs as provisional until published. Clients must not treat a positive remaining quota as a guarantee.

For idempotency keys, see [02](02-api-mcp.md#writes-retries-and-concurrency): a missing key, a reused key with different input and a still-processing duplicate are three different errors.

## Test the failure path, not just error helpers

Send actual HTTP requests and invoke actual MCP tools in a test fixture. Verify missing auth, wrong scope, wrong owner, malformed payload, invalid field values, stale state, duplicate keys, oversized bodies, rate limits and upstream failures relevant to the product. Confirm no mutation happened on denied requests and that one key produces one effect.

Also test the CDN/gateway. If it returns an HTML challenge before the app, your application error serializer never runs. Provide an approved machine authentication route or documented policy/help response rather than asking agents to bypass protections.

## Sources

- [HTTP semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html) (`428`, `429`), [problem details, RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) and [bearer token usage, RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html).
- [OAuth Protected Resource Metadata, RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html).
- [RateLimit header fields draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/): work in progress.
- [MCP tool errors (2026-07-28)](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#error-handling) and [MCP authorization error handling](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization#error-handling).
- SDK error guidance: [v1 (`@modelcontextprotocol/sdk`, used by the example)](https://ts.sdk.modelcontextprotocol.io/server.html#error-handling) and [v2](https://ts.sdk.modelcontextprotocol.io/v2/servers/errors). The v2 API names (`ProtocolError`) differ from v1 (`McpError`); read the docs for the SDK you installed.
