import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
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
test("same key creates once; changed payload conflicts; key order is irrelevant", async (t) => {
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
  assert.equal(conflict.status, 409);
  assert.equal(
    (await (await fetch(base + "/api/items")).json()).items.length,
    2,
  );
});
test("validation, body limits, methods, Origin and missing resources are explicit", async (t) => {
  const { base } = await fixture(t);
  assert.equal((await post(base, WRITE, "bad")).status, 422);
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
