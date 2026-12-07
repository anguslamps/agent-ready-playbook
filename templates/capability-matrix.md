# Capability coverage matrix

Product / version / date:
Scope and excluded systems:
Evidence environment (local/staging/production):

Use one row per business capability. Replace the illustrative rows; do not treat them as your product's inventory.

| Capability / UI journey | HTML read/continuation | API operation + schema | MCP tool/resource | Auth/tenant/scope | Effects + idempotency | Error/recovery | Event/outcome | Evidence/status |
|---|---|---|---|---|---|---|---|---|
| Browse public items | `/items` + `rel="next"` links | `GET /api/items?cursor=` | `list_items` (cursor) | Public | Read-only | 429 + Retry-After | items.list | Unknown until tested |
| Create item | HTML form or human continuation | `POST /api/items` | `create_item` | User, items:write | Idempotency key + atomic receipt | 401/403/422/409; tool `isError` | items.create | Unknown until tested |
| Export results | Status/result link | Start + get job + download | export/status tools | Owner + export scope | Async; cancel semantics | quota/outage | export.completed | Unknown until tested |

Statuses: verified (cite test/response), gap (cite missing behavior), unknown (say why), not applicable (justify).

Inventory reminders: account lifecycle, onboarding, search/filter/pagination, CRUD, sharing/invitations, uploads/downloads, saved settings, billing/entitlements, async jobs/status/cancel, exports/deletion, human approvals. Don't invent APIs for pure presentation changes or external links.
