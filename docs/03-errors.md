# 03 · Errors an agent can recover from

## An error is part of the interface

A useful failure answers: what happened, whether it is safe to retry, what input/permission is missing, and what to do next. A raw `403`, a login page in a JSON response, or `{ "error": "failed" }` forces guessing. Guessing is particularly bad when retries can charge a card, send a message or duplicate a job.

Use a stable machine code plus a human-readable explanation. Keep recovery guidance concrete and bounded. “Ask the owner for the `projects:write` scope” is actionable; “try harder” is not.

## Choose status by cause

| Status | Typical cause | Useful recovery |
|---|---|---|
| 400 / 422 | Malformed request / invalid fields | Name safe field paths, constraints, example |
| 401 | Missing/expired/invalid authentication | Document authentication; bearer challenge as applicable |
| 403 | Authenticated but not permitted; or a policy denial | Required scope/role or approved support route |
| 404 | Resource absent or deliberately concealed | Correct identifier/list route; don't reveal private existence |
| 409 / 412 | Duplicate conflict / stale precondition | Read current state or use a new intentional operation |
| 429 | Rate/quota limit | Retry-After or reset information when available |
| 503 | Temporary upstream/service failure | Bounded retry only if safe; status/result lookup for writes |

A 403 is not always missing scope: it may be invalid Origin, tenant policy, a disabled feature or an edge firewall. Preserve that distinction. Do not reveal whether someone else's private resource exists simply to make the error more informative.

## HTTP representation

[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) supplies the problem-details envelope. Our `code`, `retryable`, `required_scopes` and `next_steps` fields are **application extensions**, not standardized names.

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

Use the bearer challenge only when bearer semantics apply. A missing credential shouldn't be mislabeled as insufficient scope. Return the same status in HTTP and the envelope. Problem type URLs should describe the error category and recovery, not be dead links.

Use `instance`/request IDs for correlation rather than logging the entire request. Do not emit access tokens, raw SQL, stack traces, secret policy internals, private object names or another user's data. Validate next-step URLs; error text is data, not an instruction to an agent to run a command or disclose credentials.

## MCP has two failure layers

Distinguish protocol errors (unknown method, invalid protocol shape) from execution errors (known tool could not complete its operation). Use the negotiated SDK's tool failure result mechanism for the latter—commonly `isError: true` with useful text and structured details. Do not turn a declined business operation into a success-looking receipt or an unhandled transport disconnect.

The reference adapter preserves the API problem under a structured `problem` field and returns a textual summary for clients that primarily read text. That envelope is our example contract. Match schemas and error conventions to the SDK/protocol version you deploy.

For remote MCP, transport authentication can fail before tool dispatch. Document HTTP 401/403 recovery and metadata discovery separately from tool results. Don't wrap a transport auth failure as a misleading successful tool call.

## Retry policy

Make retryability operation-aware. A client may retry a read after temporary failure with backoff and jitter. A write with an unknown outcome should query its operation receipt or retry with the **same** idempotency key. A new key may cause a second effect. Validation, denied scope and stale quote failures need changed state/authority, not blind repetition.

State the retry window and upper bounds. Don't promise retry times you can't control. Preserve rate-limit headers through gateways and adapters. A tool can expose `retry_after_seconds` as an explicit extension, but it should agree with server behavior.

## Test the failure path, not just error helpers

Send actual HTTP requests and invoke actual MCP tools in a test fixture. Verify missing auth, wrong scope, wrong owner, malformed payload, invalid field values, stale state, duplicate keys, oversized bodies, rate limits and upstream failures relevant to the product. Confirm no mutation happened on denied requests and that one key produces one effect.

Also test the CDN/gateway. If it returns an HTML challenge before the app, your application error serializer never runs. Provide an approved machine authentication route or documented policy/help response rather than asking agents to bypass protections.

## Sources

- [HTTP semantics](https://www.rfc-editor.org/rfc/rfc9110.html) and [bearer token usage](https://www.rfc-editor.org/rfc/rfc6750.html).
- [MCP tool errors](https://modelcontextprotocol.io/specification/latest/server/tools) and [SDK error guidance](https://ts.sdk.modelcontextprotocol.io/v2/servers/errors): check compatibility with your installed SDK.
