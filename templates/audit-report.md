# Agent-readiness audit

## Scope and evidence

- Product/repository/release:
- Date and environments:
- Public/app/API/MCP origins:
- Authority and test accounts:
- Commands actually run and outcomes:
- Inaccessible areas and limitations:

## Findings

| Layer | Status | Evidence (path/route/test) | Consequence | Next step |
|---|---|---|---|---|
| Useful HTML | unknown | | | |
| API/MCP parity | unknown | | | |
| Actionable errors | unknown | | | |
| Discovery/crawl policy | unknown | | | |
| Agent observability | unknown | | | |

Attach the complete capability matrix. Never infer signed-in behavior from a public homepage.

## Prioritized implementation tasks

For each: priority, capability, exact components/files, proposed change, dependencies, acceptance test, rollout/rollback, owner. Separate completed changes from proposals. Link supporting research and specify versions.

## Verification

- Useful content outside scripts on list and detail pages; main controls have correct accessibility-tree roles and names.
- API and real MCP client complete equivalent core journeys.
- Missing auth, scope, wrong owner, invalid input, duplicates, stale state, rate limits, expired cursors and outages tested where applicable.
- `401` carries `WWW-Authenticate`; `429` carries `Retry-After`; MCP input-validation failures are `isError` tool results.
- MCP protocol revision and SDK version tested:
- No unintended mutation; repeat key does not repeat effect.
- Discovery files are correct types, policy preserved, links resolve; `/robots.txt` does not return `5xx`.
- Events are correlated, minimized and sanitized; edge coverage explicit.

## Open decisions

Record unknowns and decisions requiring the owner's input; don't manufacture answers. No production deployment claim without deployed evidence.
