# Working on this repository

This is a public, vendor-neutral playbook. For auditing a different product, use `prompts/agent-audit.md`; this file governs contributions to the playbook itself.

- Keep the five guides, templates and reference app consistent.
- Distinguish standards, proposals, design recommendations and observed test results. Date protocol/tooling research; link to primary sources and pin compatibility claims.
- No private customer/company inventories, production URLs from private work, secrets, tokens, personal analytics or real user content in examples or commits. Use `example.com` and synthetic data.
- Do not claim a heuristic scan proves end-to-end readiness or security. Unknown is a valid result.
- Reuse maintained parsers and official MCP SDKs; no hand-written protocol substitute.
- Keep the example local-only and dependency-light. No telemetry SDKs, remote collectors or paid services.
- Run `npm ci`, `npm test`, `npm run check` for code/example changes. Update tests for contract behavior, not formatting trivia.
- Never commit `node_modules`, `.env`, audit reports from real targets or credentials.
