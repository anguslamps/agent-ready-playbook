// Local, dependency-free harness for worker.mjs. NOT workerd and NOT `wrangler dev`.
//
// - createAssets(): a file-system stand-in for the ASSETS binding. It approximates
//   html_handling "auto-trailing-slash" (/x serves x.html or x/index.html) and
//   not_found_handling "404-page" (unmatched paths serve 404.html with status 404).
//   It does not emulate redirects, ETags, _headers/_redirects or Cloudflare's MIME table.
// - createLocalServer(): bridges node:http to the Worker's fetch(request, env).
//   request.cf is deliberately absent, as it would be for any non-Cloudflare client:
//   nothing a client sends can populate it.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createWorker } from "./worker.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

export function createAssets(
  directory = fileURLToPath(new URL("./public/", import.meta.url)),
) {
  const root = normalize(directory);
  const file = async (relative) => {
    const path = normalize(join(root, relative));
    if (!path.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
    try {
      return (await stat(path)).isFile() ? path : null;
    } catch {
      return null;
    }
  };
  return {
    async fetch(input) {
      const request = input instanceof Request ? input : new Request(input);
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      const found =
        (await file(pathname)) ||
        (await file(`${pathname}.html`)) ||
        (await file(join(pathname, "index.html")));
      const path = found || (await file("404.html"));
      const body = request.method === "HEAD" ? null : await readFile(path);
      return new Response(body, {
        status: found ? 200 : 404,
        headers: {
          "Content-Type": TYPES[extname(path)] || "application/octet-stream",
        },
      });
    },
  };
}

export function createLocalServer({
  worker = createWorker(),
  env = { ASSETS: createAssets() },
} = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const { port } = server.address();
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers))
        if (value !== undefined)
          headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      const hasBody = !["GET", "HEAD"].includes(req.method);
      const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
        method: req.method,
        headers,
        body: hasBody ? Readable.toWeb(req) : undefined,
        duplex: hasBody ? "half" : undefined,
      });
      const response = await worker.fetch(request, env, {
        waitUntil() {},
        passThroughOnException() {},
      });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body && req.method !== "HEAD")
        for await (const chunk of response.body) res.write(chunk);
      res.end();
    } catch {
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Local harness error.\n");
    }
  });
  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.PORT || 8787);
  createLocalServer().listen(port, "127.0.0.1", () =>
    console.log(`Worker recipe (local harness): http://127.0.0.1:${port}`),
  );
}
