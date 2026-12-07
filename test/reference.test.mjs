import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  discoverOAuthProtectedResourceMetadata,
  extractWWWAuthenticateParams,
} from "@modelcontextprotocol/sdk/client/auth.js";
import { OAuthProtectedResourceMetadataSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import http from "node:http";
import { createApp } from "../examples/reference-app/server.mjs";
import { createMcp } from "../examples/reference-app/mcp.mjs";
import { inspectHtml, audit } from "../scripts/audit.mjs";

const WRITE = "synthetic-writer-fixture";
const READ = "synthetic-reader-fixture";
async function fixture(t) {
  const events = [];
  const server = createApp({
    writeToken: WRITE,
    readToken: READ,
    log: (e) => events.push(e),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  return { base: `http://127.0.0.1:${server.address().port}`, events };
}
const post = (
  base,
  token = WRITE,
  key = "fixture-key-0001",
  body = { title: "Synthetic title", body: "Synthetic body" },
) =>
  fetch(`${base}/api/items`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
async function clientFor(t, base, token) {
  const mcp = createMcp({ baseUrl: base, token });
  const client = new Client({ name: "fixture-client", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await mcp.connect(b);
  await client.connect(a);
  t.after(async () => {
    await client.close();
    await mcp.close();
  });
  return client;
}
test("useful list/detail HTML and discovery exist without JS", async (t) => {
  const { base } = await fixture(t);
  const response = await fetch(base);
  const html = await response.text();
  assert.match(inspectHtml(html).text, /Welcome, agents/);
  assert.match(html, /href="\/items\/welcome"/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(
    inspectHtml(await (await fetch(`${base}/items/welcome`)).text()).text,
    /readable without JavaScript/,
  );
  for (const path of [
    "/robots.txt",
    "/sitemap.xml",
    "/llms.txt",
    "/agents",
    "/openapi.json",
  ])
    assert.equal((await fetch(base + path)).status, 200, path);
  const spec = await (await fetch(base + "/openapi.json")).json();
  assert.ok(spec.paths["/api/items"].post);
  const report = await audit(base);
  assert.ok(!report.findings.some((f) => f.status === "gap"));
  assert.ok(
    report.findings.some(
      (f) => f.id === "capability-parity" && f.status === "review",
    ),
  );
});
test("API auth errors explain next steps and do not mutate", async (t) => {
  const { base } = await fixture(t);
  for (const [token, status] of [
    ["", 401],
    [READ, 403],
  ]) {
    const response = await post(base, token);
    assert.equal(response.status, status);
    assert.match(
      response.headers.get("content-type"),
      /application\/problem\+json/,
    );
    const problem = await response.json();
    assert.equal(problem.status, status);
    assert.equal(problem.retryable, false);
    assert.ok(problem.next_steps[0].description);
    assert.ok(problem.instance.startsWith("urn:request:"));
    if (status === 403) {
      assert.deepEqual(problem.required_scopes, ["items:write"]);
      assert.match(
        response.headers.get("www-authenticate"),
        /insufficient_scope/,
      );
    }
  }
  assert.equal(
    (await (await fetch(base + "/api/items")).json()).items.length,
    1,
  );
});
test("same key creates once; changed payload is 422; key order is irrelevant", async (t) => {
  const { base } = await fixture(t);
  const first = await post(base);
  assert.equal(first.status, 201);
  const item = await first.json();
  const replay = await post(base, WRITE, "fixture-key-0001", {
    body: "Synthetic body",
    title: "Synthetic title",
  });
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), item);
  const conflict = await post(base, WRITE, "fixture-key-0001", {
    title: "Different",
    body: "Synthetic body",
  });
  assert.equal(conflict.status, 422);
  assert.equal((await conflict.json()).code, "idempotency_key_reused");
  assert.equal(
    (await (await fetch(base + "/api/items")).json()).items.length,
    2,
  );
});
test("validation, body limits, methods, Origin and missing resources are explicit", async (t) => {
  const { base } = await fixture(t);
  const badKey = await post(base, WRITE, "bad");
  assert.equal(badKey.status, 400);
  assert.equal((await badKey.json()).code, "idempotency_key_required");
  assert.equal(
    (await post(base, WRITE, "valid-key-0000", { title: "  ", body: "x" }))
      .status,
    422,
  );
  assert.equal(
    (
      await post(base, WRITE, "valid-key-0000", {
        title: "x",
        body: "x",
        admin: true,
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await fetch(base + "/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await post(base, WRITE, "huge-key-0000", {
        title: "x",
        body: "x".repeat(20000),
      })
    ).status,
    413,
  );
  const origin = await fetch(base + "/api/items", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.com",
    },
    body: "{}",
  });
  assert.equal(origin.status, 403);
  assert.equal((await origin.json()).code, "origin_denied");
  const method = await fetch(base + "/api/items", { method: "DELETE" });
  assert.equal(method.status, 405);
  assert.match(method.headers.get("allow"), /GET/);
  assert.equal((await fetch(base + "/api/items/missing")).status, 404);
});
test("HTML form creates an escaped item and redirects without JS", async (t) => {
  const { base } = await fixture(t);
  const response = await fetch(base + "/items", {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      title: "<script>fixture</script>",
      body: "<b>not markup</b>",
      token: WRITE,
      key: "html-fixture-key",
    }),
  });
  assert.equal(response.status, 303);
  const html = await (
    await fetch(base + response.headers.get("location"))
  ).text();
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  const denied = await fetch(base + "/items", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      title: "x",
      body: "y",
      token: READ,
      key: "html-denied-key",
    }),
  });
  assert.equal(denied.status, 403);
  assert.match(await denied.text(), /write token/);
});
test("logs exclude tokens, bodies, raw UA, query strings and claimed verification", async (t) => {
  const { base, events } = await fixture(t);
  await post(base);
  await fetch(base + "/api/items?secret=synthetic-query", {
    headers: {
      "User-Agent": "ExampleAgent secret-agent-string",
      "X-Verified-Agent": "true",
      Authorization: `Bearer ${WRITE}`,
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const serialized = JSON.stringify(events);
  for (const secret of [
    WRITE,
    "Synthetic body",
    "synthetic-query",
    "secret-agent-string",
  ])
    assert.ok(!serialized.includes(secret), secret);
  assert.ok(events.every((e) => e.verification === "unknown"));
  assert.ok(events.every((e) => !("url" in e)));
});
test("real MCP client lists/reads/creates via HTTP with API-equivalent result", async (t) => {
  const { base, events } = await fixture(t);
  const client = await clientFor(t, base, WRITE);
  assert.deepEqual((await client.listTools()).tools.map((x) => x.name).sort(), [
    "create_item",
    "get_item",
    "list_items",
  ]);
  const listed = await client.callTool({ name: "list_items", arguments: {} });
  assert.equal(listed.isError, false);
  assert.equal(listed.structuredContent.result.items[0].id, "welcome");
  const input = {
    title: "MCP item",
    body: "Synthetic content",
    idempotency_key: "mcp-fixture-key",
  };
  const created = await client.callTool({
    name: "create_item",
    arguments: input,
  });
  assert.equal(created.isError, false);
  const item = created.structuredContent.result;
  assert.deepEqual(
    await (await fetch(base + `/api/items/${item.id}`)).json(),
    item,
  );
  const replay = await client.callTool({
    name: "create_item",
    arguments: input,
  });
  assert.deepEqual(replay.structuredContent.result, item);
  const read = await client.callTool({
    name: "get_item",
    arguments: { id: item.id },
  });
  assert.deepEqual(read.structuredContent.result, item);
  assert.ok(
    events.some(
      (e) =>
        e.declared_agent === "reference-mcp" && e.verification === "unknown",
    ),
  );
});
test("MCP preserves 403 recovery and missing-item failures as tool errors", async (t) => {
  const { base } = await fixture(t);
  const client = await clientFor(t, base, READ);
  const denied = await client.callTool({
    name: "create_item",
    arguments: {
      title: "No write",
      body: "x",
      idempotency_key: "mcp-denied-key",
    },
  });
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent.problem.status, 403);
  assert.deepEqual(denied.structuredContent.problem.required_scopes, [
    "items:write",
  ]);
  assert.match(denied.content[0].text, /next_steps/);
  const missing = await client.callTool({
    name: "get_item",
    arguments: { id: "missing" },
  });
  assert.equal(missing.isError, true);
  assert.equal(missing.structuredContent.problem.status, 404);
});
test("stdio-launched MCP client completes a real public API read", async (t) => {
  const { base } = await fixture(t);
  const client = new Client({ name: "stdio-fixture", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      new URL("../examples/reference-app/mcp.mjs", import.meta.url).pathname,
    ],
    env: { ...process.env, DEMO_API_URL: base },
    stderr: "pipe",
  });
  t.after(() => client.close());
  await client.connect(transport);
  const result = await client.callTool({ name: "list_items", arguments: {} });
  assert.equal(result.isError, false);
  assert.equal(result.structuredContent.result.items[0].id, "welcome");
});

// ---- Remote MCP over Streamable HTTP at /mcp ----

// A real SDK client over StreamableHTTPClientTransport. `responses` records
// every HTTP response so tests can inspect status codes and challenges.
async function remoteClient(t, base, { token, headers = {} } = {}) {
  const responses = [];
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    },
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      // Record status, headers and body text. The endpoint replies with JSON
      // (not SSE), so reading a clone to the end is safe here.
      responses.push({
        status: response.status,
        headers: response.headers,
        text: await response.clone().text(),
      });
      return response;
    },
  });
  const client = new Client({ name: "remote-fixture", version: "1" });
  t.after(() => client.close());
  await client.connect(transport);
  return { client, responses };
}
const remoteInput = {
  title: "Remote item",
  body: "Synthetic remote content",
  idempotency_key: "remote-fixture-key",
};

test("remote MCP exposes the same tool definitions as the stdio adapter", async (t) => {
  const { base } = await fixture(t);
  const { client: remote } = await remoteClient(t, base);
  const local = await clientFor(t, base, "");
  const definitions = async (client) =>
    JSON.parse(JSON.stringify((await client.listTools()).tools));
  assert.deepEqual(await definitions(remote), await definitions(local));
});

test("remote MCP: anonymous list/get work through a real Streamable HTTP client", async (t) => {
  const { base, events } = await fixture(t);
  const { client } = await remoteClient(t, base);
  const listed = await client.callTool({ name: "list_items", arguments: {} });
  assert.equal(listed.isError, false);
  assert.equal(listed.structuredContent.result.items[0].id, "welcome");
  const read = await client.callTool({
    name: "get_item",
    arguments: { id: "welcome" },
  });
  assert.deepEqual(
    read.structuredContent.result,
    await (await fetch(`${base}/api/items/welcome`)).json(),
  );
  const missing = await client.callTool({
    name: "get_item",
    arguments: { id: "missing" },
  });
  assert.equal(missing.isError, true);
  assert.equal(missing.structuredContent.problem.status, 404);
  assert.ok(missing.structuredContent.problem.next_steps[0].description);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(
    events.some((e) => e.route_template === "/mcp" && e.status === 200),
  );
});

test("remote MCP: create without a token gets 401 + RFC 9728 discovery and does not mutate", async (t) => {
  const { base } = await fixture(t);
  const { client, responses } = await remoteClient(t, base);
  await assert.rejects(
    client.callTool({ name: "create_item", arguments: remoteInput }),
    (error) => error instanceof StreamableHTTPError && error.code === 401,
  );
  const challenge = responses.at(-1);
  assert.equal(challenge.status, 401);
  const header = challenge.headers.get("www-authenticate");
  assert.match(header, /^Bearer /);
  assert.doesNotMatch(
    header,
    /error=/,
    "no error code when no credential was sent",
  );
  const { resourceMetadataUrl, scope } =
    extractWWWAuthenticateParams(challenge);
  assert.equal(scope, "items:write");
  assert.equal(
    resourceMetadataUrl.href,
    getOAuthProtectedResourceMetadataUrl(new URL(`${base}/mcp`)),
  );
  const problem = JSON.parse(challenge.text);
  assert.equal(problem.code, "authentication_required");
  assert.deepEqual(problem.required_scopes, ["items:write"]);

  // The SDK's own client-side discovery accepts the document and binds it to /mcp.
  const metadata = await discoverOAuthProtectedResourceMetadata(`${base}/mcp`, {
    resourceMetadataUrl,
  });
  OAuthProtectedResourceMetadataSchema.parse(metadata);
  assert.equal(metadata.resource, `${base}/mcp`);
  assert.ok(metadata.authorization_servers.length >= 1);
  assert.deepEqual(metadata.scopes_supported, ["items:write"]);
  assert.deepEqual(metadata.bearer_methods_supported, ["header"]);
  // Root well-known URL is the MCP spec's client fallback; same document.
  assert.deepEqual(
    await (await fetch(`${base}/.well-known/oauth-protected-resource`)).json(),
    metadata,
  );
  assert.equal(
    (await (await fetch(`${base}/api/items`)).json()).items.length,
    1,
  );
});

test("remote MCP: invalid token is 401 invalid_token; read token is 403 insufficient_scope", async (t) => {
  const { base } = await fixture(t);
  await assert.rejects(
    remoteClient(t, base, { token: "not-a-demo-token" }),
    (error) => error instanceof StreamableHTTPError && error.code === 401,
  );
  const raw = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      Authorization: "Bearer not-a-demo-token",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(raw.status, 401);
  assert.equal(extractWWWAuthenticateParams(raw).error, "invalid_token");
  assert.ok(extractWWWAuthenticateParams(raw).resourceMetadataUrl);

  const { client, responses } = await remoteClient(t, base, { token: READ });
  const listed = await client.callTool({ name: "list_items", arguments: {} });
  assert.equal(listed.isError, false);
  await assert.rejects(
    client.callTool({ name: "create_item", arguments: remoteInput }),
    (error) => error instanceof StreamableHTTPError && error.code === 403,
  );
  const stepUp = extractWWWAuthenticateParams(responses.at(-1));
  assert.equal(stepUp.error, "insufficient_scope");
  assert.equal(stepUp.scope, "items:write");
  assert.equal(
    stepUp.resourceMetadataUrl.href,
    `${base}/.well-known/oauth-protected-resource/mcp`,
  );
  assert.equal(
    (await (await fetch(`${base}/api/items`)).json()).items.length,
    1,
  );
});

test("remote MCP: write token creates once; replay is idempotent; reuse/validation failures are tool results", async (t) => {
  const { base } = await fixture(t);
  const { client } = await remoteClient(t, base, { token: WRITE });
  const created = await client.callTool({
    name: "create_item",
    arguments: remoteInput,
  });
  assert.equal(created.isError, false);
  const item = created.structuredContent.result;
  assert.deepEqual(
    await (await fetch(`${base}/api/items/${item.id}`)).json(),
    item,
  );
  const replay = await client.callTool({
    name: "create_item",
    arguments: remoteInput,
  });
  assert.deepEqual(replay.structuredContent.result, item);
  const conflict = await client.callTool({
    name: "create_item",
    arguments: { ...remoteInput, title: "Different" },
  });
  assert.equal(conflict.isError, true);
  assert.equal(conflict.structuredContent.problem.status, 422);
  assert.equal(
    conflict.structuredContent.problem.code,
    "idempotency_key_reused",
  );
  const invalid = await client.callTool({
    name: "create_item",
    arguments: {
      ...remoteInput,
      title: "   ",
      idempotency_key: "remote-blank-key",
    },
  });
  assert.equal(invalid.isError, true);
  assert.equal(invalid.structuredContent.problem.status, 422);
  // The same key through the HTTP API replays the MCP-created item: one effect.
  const viaApi = await post(base, WRITE, remoteInput.idempotency_key, {
    title: remoteInput.title,
    body: remoteInput.body,
  });
  assert.equal(viaApi.status, 200);
  assert.deepEqual(await viaApi.json(), item);
  assert.equal(
    (await (await fetch(`${base}/api/items`)).json()).items.length,
    2,
  );
});

test("remote MCP rejects a foreign Origin or Host, other methods and oversized bodies", async (t) => {
  const { base } = await fixture(t);
  await assert.rejects(
    remoteClient(t, base, { headers: { Origin: "https://example.com" } }),
    (error) => error instanceof StreamableHTTPError && error.code === 403,
  );
  const ok = await remoteClient(t, base, { headers: { Origin: base } });
  assert.equal(
    (await ok.client.callTool({ name: "list_items", arguments: {} })).isError,
    false,
  );
  const { port } = new URL(base);
  const status = await new Promise((resolve, reject) => {
    http
      .request(
        {
          host: "127.0.0.1",
          port,
          path: "/mcp",
          method: "POST",
          headers: {
            Host: "rebound.example.com",
            "Content-Type": "application/json",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      )
      .on("error", reject)
      .end("{}");
  });
  assert.equal(status, 403);
  const get = await fetch(`${base}/mcp`, {
    headers: { Accept: "text/event-stream" },
  });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST");
  const huge = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ padding: "x".repeat(20000) }),
  });
  assert.equal(huge.status, 413);
  const garbage = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: "{",
  });
  assert.equal(garbage.status, 400);
  assert.equal((await garbage.json()).error.code, -32700);
});
