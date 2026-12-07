# Executed recipe fixtures

Small, dependency-free fixtures for the [stack recipes](../../docs/recipes/README.md). [`test/recipes.test.mjs`](../../test/recipes.test.mjs) starts each one on `127.0.0.1` and checks it over real HTTP. All content is synthetic.

| Fixture | Run | Recipe |
|---|---|---|
| [`node-http/app.mjs`](node-http/app.mjs) | `node examples/recipes/node-http/app.mjs` | [node:http and Express](../../docs/recipes/node-http-express.md) |
| [`cloudflare-worker/worker.mjs`](cloudflare-worker/worker.mjs) via [`local-dev.mjs`](cloudflare-worker/local-dev.mjs) | `node examples/recipes/cloudflare-worker/local-dev.mjs` | [Static site + Cloudflare Worker](../../docs/recipes/static-cloudflare-worker.md) |
| [`shared/http-helpers.mjs`](shared/http-helpers.mjs) | Imported by both | Accept negotiation, JSON-LD escaping, problem details, declared client family |

These are teaching fixtures, not production starters. They have no authentication, writes or caching. The Worker harness is not workerd. For writes, idempotency, auth errors and a real MCP adapter, see the [reference app](../reference-app/README.md).
