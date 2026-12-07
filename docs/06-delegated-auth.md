# 06 · Delegated auth: agents acting for users

## The question

When an agent creates, buys, sends or deletes something "for" a person, three questions need separate answers. Who is the person? Which software is acting? Did the person allow this action, through this software, right now? A product that answers all three with one credential (a pasted password, a shared API key, a session cookie copied into a script) can't scope the agent, can't revoke it without locking out the person, and can't tell afterwards who did what.

The working answer for HTTP APIs and remote MCP servers is OAuth: the person grants a specific client a scoped, short-lived, revocable token for a specific resource. This guide covers how to apply that to agents, and where it stops: risky writes, operator identity, rate limits and errors.

Reviewed **2026-12-06**. The MCP authorization spec and several drafts cited here change often; pin the revision you implement.

## Three identities, not one

| Identity | Question | Typical evidence | Grants permission? |
|---|---|---|---|
| Resource owner (user) | Whose data and authority? | Subject (`sub`) of an access token issued after the user signed in and consented | Yes, within granted scopes |
| Client (the agent application) | Which software holds the token? | `client_id` in the token; a registered or metadata-document client | Only together with the user's grant |
| Operator (who runs the agent's infrastructure) | Whose machines sent this request? | A verified bot signature (Web Bot Auth), an edge "verified bot" classification | **No**: attribution and rate-limit input only |

Keep these as separate fields in logs and policy (see [05 · Observability](05-observability.md)). A request can come from a well-known operator and still carry no user authority. A request with a valid user token can come from an unknown operator. Neither fact implies the other.

## OAuth is the delegation mechanism

For remote MCP, the [MCP authorization spec](https://modelcontextprotocol.io/specification/latest/basic/authorization) makes the MCP server an OAuth 2.1 **resource server**. A separate (or co-hosted) **authorization server** signs the user in, shows consent and issues tokens. The flow, as the spec describes it:

1. The client calls the MCP endpoint without a token, or with one that lacks what the operation needs.
2. The server answers `401` with `WWW-Authenticate: Bearer resource_metadata="…", scope="…"`.
3. The client fetches the [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) protected resource metadata. It names the `resource` and at least one entry in `authorization_servers`.
4. The client discovers the authorization server's metadata ([RFC 8414](https://www.rfc-editor.org/rfc/rfc8414.html) or OpenID Connect Discovery), obtains a client ID (pre-registration, a Client ID Metadata Document, or the older Dynamic Client Registration), and runs the authorization-code flow with PKCE (`S256`) and the [RFC 8707](https://www.rfc-editor.org/rfc/rfc8707.html) `resource` parameter set to the MCP server's canonical URI.
5. The user signs in and consents at the authorization server, never in the agent.
6. The client retries with `Authorization: Bearer …` on every request. Tokens never go in query strings.

Server-side obligations that are easy to skip:

- **Validate every token** as the spec requires: signature or introspection, issuer, expiry and **audience**. Reject tokens issued for another resource with `401`.
- **No token passthrough.** If the MCP server calls an upstream API, it uses its own credential for that API, obtained in its own OAuth flow (or a token exchange such as [RFC 8693](https://www.rfc-editor.org/rfc/rfc8693.html)). Forwarding the client's token is [explicitly forbidden](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices#token-passthrough).
- **Sessions are not authentication.** Check the token on every request, even if a transport session exists.
- **Authorization is optional for MCP**, but when you use it over HTTP, follow the spec. stdio servers take credentials from their environment instead.

The same model applies to a plain HTTP API: publish what the API needs, accept audience-bound bearer tokens, and return standard challenges. MCP adds the discovery and step-up conventions so generic clients can do this without product-specific code.

### Protocol revisions

The reference app pins `@modelcontextprotocol/sdk` 1.32.2, which implements protocol **2025-11-25**. At the time of review, `latest` resolves to **2026-07-28**. Its authorization model is the same: RFC 9728 discovery, scope challenges, audience-bound tokens. It tightens a few client duties. Clients must validate the `iss` parameter in authorization responses ([RFC 9207](https://www.rfc-editor.org/rfc/rfc9207.html)) and request the union of old and newly challenged scopes on step-up. Dynamic Client Registration is deprecated in favour of Client ID Metadata Documents. The transport changes more: it is stateless (no `initialize`; clients use `server/discover`), and requests carry `Mcp-Method` and `Mcp-Name` headers. Servers must check those headers against the body. With them, a gateway can apply per-tool authorization without parsing JSON-RPC. Use an SDK release that implements a revision; don't mix revisions by hand.

## Never take the password

- **Don't ask users to give an agent their password**, and don't build "log in as the user" automation on top of your own login form. OAuth 2.1 ([draft-ietf-oauth-v2-1](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/)) removes the resource-owner password grant. A password given to an agent can't be scoped, expired or revoked per agent.
- **Don't collect secrets in-band.** MCP [elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation) forbids form mode for passwords, API keys, access tokens and payment credentials. Use URL mode, which sends the user to a page on your domain, so the secret never passes through the client or the model's context.
- **Third-party access is a separate grant.** If your MCP server needs the user's account at another service, the server becomes an OAuth client of that service and the user authorizes it directly (for example through a URL-mode elicitation). Bind the resulting token to the user's identity from your own authorization server, not to a session ID. Check that the person who completes the flow is the person who started it.
- **Don't ask for "an API key from your settings page" as the main path** for user-delegated work. Personal tokens are fine for developers scripting their own account. They are a poor fit for consumer agents: broad, long-lived and rarely revoked.

## Scopes: narrow, task-shaped, incremental

Design scopes around capabilities from your [capability matrix](../templates/capability-matrix.md), such as `items:write` or `orders:create`. Avoid `full_access` or one scope per HTTP method. The MCP spec's [scope minimization guidance](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices#scope-minimization) applies to any API:

- Keep `scopes_supported` to what basic use needs. Ask for more through a targeted challenge when a privileged operation is first attempted.
- A runtime scope gap gets `403` with `WWW-Authenticate: Bearer error="insufficient_scope", scope="…", resource_metadata="…"`. Put **every** scope the operation needs in one challenge, not one per retry.
- Accept down-scoped tokens. The user may grant less than the client asked for, and the client should still work within what was granted.
- When one scope isn't specific enough (pay *this* amount to *this* payee), consider transaction-shaped authorization such as [Rich Authorization Requests (RFC 9396)](https://www.rfc-editor.org/rfc/rfc9396.html) instead of inventing broader scopes.
- Scopes say what the client *may* attempt. The server still checks ownership, tenant, plan and policy on every request.

## Tokens: short-lived, audience-bound, revocable

- **Short access tokens** (minutes, not months) limit what a leaked token can do. Refresh tokens for public clients are rotated, per the MCP spec and OAuth 2.1.
- **Audience-bound**: a token for `https://api.example.com/mcp` must fail at `https://billing.example.com`. That's RFC 8707 at issuance and an audience check at the resource.
- **Revocable by the user**, in a place they can find: "Connected agents and apps" with client name, scopes granted, last used, and a revoke button. Support [token revocation (RFC 7009)](https://www.rfc-editor.org/rfc/rfc7009.html) for clients that log out.
- **Revocation must take effect.** With self-contained JWTs ([RFC 9068](https://www.rfc-editor.org/rfc/rfc9068.html)), short expiry bounds the delay. For sensitive scopes, use introspection ([RFC 7662](https://www.rfc-editor.org/rfc/rfc7662.html)) or a revocation list so a revoked grant stops working promptly.
- **Never log tokens.** Log the token's `client_id`, subject (or a pseudonymous ID), granted scopes and request ID.

## Consent people can understand

The consent screen is where delegation actually happens. Make it specific:

- Name the client and show where it will send the user back (redirect host). The MCP spec notes that a Client ID Metadata Document can't prevent a `localhost` redirect from impersonating a known client. Warn when the redirect is localhost-only.
- List the scopes in product language ("create public items in your notebook"), not raw scope strings.
- Record consent per user **and per client**. A proxy MCP server that uses a single static client ID upstream must get its own per-client consent first, or it becomes a [confused deputy](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices#confused-deputy-problem).
- Protect the consent page itself: CSRF protection, `frame-ancestors 'none'`, exact redirect URI matching, single-use `state`.
- Let people see and undo it later (see revocation above).

## Step-up confirmation for risky writes

A scope granted last week shouldn't automatically cover a payment, a deletion or a message to a customer today. Separate **having permission** from **confirming this specific action**:

1. **Preview, then commit.** A `quote_order` or `preview_delete` tool returns exactly what will happen and an opaque confirmation reference. The commit operation accepts only that reference, bound to the same user, client, parameters and an expiry.
2. **Get the confirmation from the person, not the model.** Options include an out-of-band approval on the user's device ([OpenID CIBA](https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html)), a URL-mode elicitation to a confirmation page on your domain, or re-authentication.
3. **Signal step-up in machine-readable form.** [RFC 9470](https://www.rfc-editor.org/rfc/rfc9470.html) defines `401` with `WWW-Authenticate: Bearer error="insufficient_user_authentication", acr_values="…", max_age=…` when the token's sign-in event is too weak or too old. Use `insufficient_scope` when the grant is missing a scope.
4. **Keep idempotency keys across the confirmation.** A retry after confirmation must not cause a second effect (see [02 · API + MCP](02-api-mcp.md)).

Don't use a `confirmed: true` argument as proof of consent. The model can set it. Tool annotations such as `destructiveHint` are hints for client UX, not enforcement.

## Operator identity is not user authorization

Operator verification answers "whose infrastructure sent this request?". [Web Bot Auth](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/) (an IETF working-group draft, still changing) has automated clients sign requests with [HTTP Message Signatures (RFC 9421)](https://www.rfc-editor.org/rfc/rfc9421.html) and publish keys at a `Signature-Agent` URL. Edge providers also offer [verified bot](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/) classifications, including [Web Bot Auth](https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/).

Use a verified operator identity to:

- attribute traffic and set fair per-operator rate limits,
- let known crawlers and agents through anti-abuse layers that would otherwise challenge them,
- contact an operator when something misbehaves.

Don't use it to read private data, act on an account, or skip consent. That needs a user-delegated token. Don't trust unverified claims either: `User-Agent`, MCP `clientInfo` and a `Signature-Agent` header without a valid signature are all self-reported.

## Rate limits instead of bot walls

An authorized agent that hits a CAPTCHA, an HTML challenge page or a silent block can't recover, and usually retries. Once a client has a valid token, use limits it can read:

- Limit per token, client and user (and per verified operator for anonymous traffic), not per IP or `User-Agent`.
- Return `429 Too Many Requests` ([RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html)) with `Retry-After` ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after)). Consider the `RateLimit` / `RateLimit-Policy` fields from [draft-ietf-httpapi-ratelimit-headers](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/) so clients can slow down before hitting the limit.
- Exempt documented API and MCP routes from interactive browser challenges at the edge. Keep abuse protection there, but answer in the API's format.
- Put stricter, separate budgets on writes and risky actions. A runaway agent loop should hit a limit, not a credit card.

## Machine-readable auth failures

Every auth failure should tell the client *which* step to take next. Extend [03 · Errors](03-errors.md) with these cases:

| Situation | Status | Challenge (`WWW-Authenticate`) | Client's next step |
|---|---|---|---|
| No credential on a protected operation | 401 | `Bearer resource_metadata="…", scope="…"` (no `error`, per [RFC 6750 §3.1](https://www.rfc-editor.org/rfc/rfc6750.html#section-3.1)) | Discover the authorization server; ask the user to authorize |
| Expired, revoked, malformed or wrong-audience token | 401 | `Bearer error="invalid_token", resource_metadata="…"` | Refresh, or re-authorize |
| Valid token, missing scope | 403 | `Bearer error="insufficient_scope", scope="…", resource_metadata="…"` | Step-up authorization with the union of scopes |
| Valid token, sign-in too weak or too old | 401 | `Bearer error="insufficient_user_authentication", acr_values="…", max_age=…` | Re-authenticate at the required level |
| Authorized, but policy says no (owner, tenant, plan) | 403 | None, or a product-specific code | Stop; show the user the reason |
| Rate limited | 429 | None; `Retry-After` | Wait; don't change credentials |

Add a [problem details](https://www.rfc-editor.org/rfc/rfc9457.html) body with a stable `code`, `required_scopes` and `next_steps`. Never put a login page in a JSON response.

In MCP, keep the layers apart. Transport-level authorization (401/403 challenges) happens **before** tool dispatch, as HTTP responses the client's OAuth logic handles. Business outcomes after authorization (not found, conflict, invalid input, policy denial) are **tool results** with `isError: true`, so the model can read them and recover.

## What the reference app demonstrates

The [reference app](../examples/reference-app/README.md) adds a remote MCP endpoint at `/mcp` using the official SDK's Streamable HTTP transport:

- Public read tools work anonymously. `create_item` without a token gets `401` with `resource_metadata` and `scope="items:write"`, and the server serves the RFC 9728 document.
- An unknown token gets `401 invalid_token`. A token without `items:write` gets `403 insufficient_scope` (the SDK's `requireBearerAuth` builds both challenges).
- Origin and Host are validated against loopback (DNS-rebinding defence), request bodies are capped, and the remote tools share one definition with the stdio adapter.
- Remote tools call the same in-process service as the API, as the token's principal. The inbound token is never forwarded.

It deliberately **does not** run an authorization server. Its metadata names a placeholder (`https://auth.example.com`), and tokens are static local demo values. A production deployment points `authorization_servers` at a real OAuth 2.1 authorization server, validates issuer, expiry and audience on each request, and adds the consent, revocation and step-up pieces above. Tests cover the SDK 1.32.2 client only.

## Acceptance tests

For each protected capability, in an isolated environment:

1. No token → 401 with a `resource_metadata` URL that resolves to a valid RFC 9728 document whose `resource` matches the endpoint.
2. Token for a different audience, expired token, revoked token → 401 `invalid_token`; nothing changes.
3. Token without the scope → 403 `insufficient_scope` naming every required scope; nothing changes.
4. Correct token → success; the audit event records user, client and scopes, but not the token.
5. Risky write without fresh confirmation → step-up challenge or preview-only result; with confirmation → exactly one effect, even with retries.
6. User revokes the grant → the next request fails within the documented window.
7. Burst beyond the limit → 429 with `Retry-After`; no HTML challenge on API or MCP routes.
8. A signed or verified operator request without a user token → public data only.

## Sources

Reviewed 2026-12-06. Drafts are work in progress; check the current version before relying on details.

- MCP: [authorization (latest, 2026-07-28 at review)](https://modelcontextprotocol.io/specification/latest/basic/authorization), [authorization 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) (implemented by SDK 1.32.2), [security best practices](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices), [elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation), [Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports/streamable-http).
- OAuth core: [OAuth 2.1 draft](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/) (-17 at review), [OAuth 2.0 Security BCP (RFC 9700)](https://www.rfc-editor.org/rfc/rfc9700.html), [Bearer tokens (RFC 6750)](https://www.rfc-editor.org/rfc/rfc6750.html), [Protected Resource Metadata (RFC 9728)](https://www.rfc-editor.org/rfc/rfc9728.html), [Resource Indicators (RFC 8707)](https://www.rfc-editor.org/rfc/rfc8707.html), [AS Metadata (RFC 8414)](https://www.rfc-editor.org/rfc/rfc8414.html), [Issuer identification (RFC 9207)](https://www.rfc-editor.org/rfc/rfc9207.html).
- Token lifecycle: [Revocation (RFC 7009)](https://www.rfc-editor.org/rfc/rfc7009.html), [Introspection (RFC 7662)](https://www.rfc-editor.org/rfc/rfc7662.html), [JWT access tokens (RFC 9068)](https://www.rfc-editor.org/rfc/rfc9068.html), [Token exchange (RFC 8693)](https://www.rfc-editor.org/rfc/rfc8693.html).
- Fine-grained and step-up: [Rich Authorization Requests (RFC 9396)](https://www.rfc-editor.org/rfc/rfc9396.html), [Step-up authentication challenge (RFC 9470)](https://www.rfc-editor.org/rfc/rfc9470.html), [OpenID CIBA](https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html).
- Operator identity: [Web Bot Auth protocol draft](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/) (-01 at review), [HTTP Message Signatures (RFC 9421)](https://www.rfc-editor.org/rfc/rfc9421.html), [Cloudflare verified bots](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/) and [Web Bot Auth](https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/).
- Limits and errors: [429 (RFC 6585)](https://www.rfc-editor.org/rfc/rfc6585.html), [Retry-After (RFC 9110)](https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after), [RateLimit header fields draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/) (-12 at review), [Problem details (RFC 9457)](https://www.rfc-editor.org/rfc/rfc9457.html).

These are recommendations built on the cited standards. Nothing here requires a product to allow agent writes at all; "read-only for agents" is a legitimate, documented choice.
