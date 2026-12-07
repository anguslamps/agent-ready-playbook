# Agent guide for YOUR PRODUCT

Replace all example values and delete unshipped capabilities before publishing.

## Read

Canonical public HTML origin, list/detail/search routes, sitemap and crawl policy. Explain private boundaries.

## Act

API origin, schema link/version, examples and supported capabilities. MCP transport, actual connection configuration, supported protocol revision(s) (for example 2026-07-28), SDK version and tool/resource catalog. If none exists, say so.

## Access

Delegated authorization flow, token audience/scopes, grant/revoke instructions, and the protected-resource metadata URL (for example `https://example.com/.well-known/oauth-protected-resource`) if you use OAuth. No secrets in URLs. Explain any human-only steps and machine-readable continuations/status.

## Reliability

Rate limits and the headers that report them (`Retry-After`; `RateLimit` fields if used, noting they are draft-based). Pagination: cursor parameter, page-size limit, cursor lifetime. Idempotency: header name, retention window, and the status for a missing key, a reused key with different input and an in-flight duplicate. Conditional requests (`ETag`, `If-Match`). Async job status/cancel, error codes, 401/403 next steps, status/support links.

## Usage preferences

If you publish Content Signals or aipref preferences, restate them here and say they are preferences, not access control. Otherwise delete this section.

## Observability

What metadata you collect, purpose/retention, declared versus verified attribution and privacy documentation.
