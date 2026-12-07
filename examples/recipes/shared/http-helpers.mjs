// Web-standard helpers shared by the executed recipe fixtures (node:http and the
// Cloudflare Worker). No Node-only APIs, so the Worker bundle can import this file.

// Self-declared client families. Maintain your own list from operator documentation;
// these are synthetic examples. A match is a *claim*, never an identity.
export const DECLARED_FAMILIES = [
  ["ExampleAgent", /^ExampleAgent\/\d/],
  ["agent-ready-audit", /^agent-ready-audit\//],
  ["curl", /^curl\//],
];

export const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

// JSON inside <script> is raw text: "</script>" would end the element. Escape the
// characters that can break out of it. The result is still valid JSON.
export const jsonForScript = (value) =>
  JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");

// Minimal RFC 9110 Accept matching: the most specific matching range sets each
// offered type's q-value; ties go to the server's order (HTML first).
export function preferredType(accept, offered) {
  const ranges = String(accept || "*/*")
    .split(",")
    .map((part) => {
      const [range, ...params] = part.trim().split(";");
      let q = 1;
      for (const p of params) {
        const [k, v] = p.trim().split("=");
        if (k?.toLowerCase() === "q") q = Number(v);
      }
      return {
        range: range.trim().toLowerCase(),
        q: Number.isFinite(q) ? q : 0,
      };
    })
    .filter((r) => r.range);
  let best = null;
  let bestQ = 0;
  for (const type of offered) {
    const major = type.split("/")[0];
    let match = null;
    let specificity = -1;
    for (const r of ranges) {
      const s =
        r.range === type
          ? 2
          : r.range === `${major}/*`
            ? 1
            : r.range === "*/*"
              ? 0
              : -1;
      if (s > specificity) {
        specificity = s;
        match = r;
      }
    }
    const q = match ? match.q : 0;
    if (q > bestQ) {
      best = type;
      bestQ = q;
    }
  }
  return best;
}

export function declaredFamily(userAgent) {
  const ua = String(userAgent || "").slice(0, 256);
  for (const [name, pattern] of DECLARED_FAMILIES)
    if (pattern.test(ua)) return name;
  return null;
}

// RFC 9457 problem details. `code`, `retryable` and `next_steps` are this
// playbook's application extensions, not standard members.
export function problemDetails({ status, code, detail, requestId, next }) {
  return {
    type: `/agents#${code}`,
    title: code.replaceAll("_", " "),
    status,
    detail,
    instance: `urn:request:${requestId}`,
    code,
    retryable: status >= 500,
    next_steps: [
      { action: "read_guidance", description: next, url: "/agents" },
    ],
  };
}
