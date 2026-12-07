# Adoption: from website to agent-usable product

An agent-readable homepage and an agent-operable application are different deliverables. Build them in order, then connect them with discovery and evidence.

## Choose the product shape

| Product | First useful slice | What not to build unnecessarily |
|---|---|---|
| Static brochure/personal site | Semantic HTML, real links, crawl policy, agent guide | Fake write APIs for outbound links |
| Documentation/catalog | Index + detail HTML, stable IDs, search/list API, read MCP resources/tools | Browser automation as the only search interface |
| Authenticated SaaS | One delegated user journey with read/write/status parity | Anonymous access to private customer data |
| Commerce/booking | Quote/availability → user approval → commit → receipt/status | A purchase tool that silently commits on search |
| Internal application | Same contracts behind the existing access boundary | Public indexing solely for scan results |

Purely visual state such as opening a menu is not a business capability. Changing a saved preference is. An outbound payment/login page can remain interactive for a human while the application offers a machine-readable continuation URL and status API.

## Phase 1 — know what exists

Fill the capability matrix from code and UI. Sample deployed routes independently: marketing and the application may be separate builds with different crawl/auth policies. Record aliases, canonical URLs, documentation, API and MCP origins. Classify data sensitivity, owner and operation risk.

Baseline checks are evidence gathering, not permission to fix everything. Mark inaccessible flows unknown. An existing endpoint may already do the work but lack documentation; an apparent API may only be a UI-specific RPC with no stable contract.

## Phase 2 — ship one vertical slice

Choose a representative journey, not the easiest landing page. Example: find a project → inspect it → create an item → poll status → retrieve a durable result. Add a useful HTML read view, typed API operations and a thin MCP adapter. Reuse one permission model across all transports. Exercise failure recovery and retries before expanding writes.

Do read-only products need MCP? A static page may already meet the read requirement. Add MCP when structured retrieval or product actions warrant it; record a deliberate not-applicable decision instead of inventing meaningless operations. For products with real interactions, aim for complete capability coverage, not just one showcase tool.

## Phase 3 — publish the contract

Add crawler directives, sitemap, public agent onboarding, schema and MCP connection instructions. If remote access uses OAuth, publish protected-resource metadata (RFC 9728); see the delegated auth guide. Do not advertise interfaces before deployment. State supported versions (including the MCP protocol revision), limits, pagination, idempotency rules, authorization, error recovery, human continuations and support channels. Verify public links from the canonical domain and from docs.

## Phase 4 — instrument and operate

Count server/edge requests, tool calls and business outcomes. Separate self-declared agents, verified operators and authenticated clients. Choose a retention window and minimum fields. Set alerts on core capability failures, not on all bot traffic. Include edge rejections so successful origin logs don't hide agent failures upstream.

## Definition of done

- Every in-scope capability has a matrix row and explicit status; exclusions have reasons.
- Representative public reads return useful HTML before JavaScript, and the main controls on one journey have correct roles and names in the accessibility tree.
- An authorized test client completes core operations via both API and MCP, with equivalent business results.
- Authentication/authorization and failure recovery are tested, including duplicate writes, rate limits and pagination to the last page.
- Discovery links resolve and accurately describe shipped behavior.
- Events join requests to outcomes without storing credentials or customer content.
- Remaining unknowns, operational risks, owners and next tasks are explicit.

## Rollout and rollback

Start read-only, then enable low-risk writes for test tenants. Use feature flags or versioned routing for a new adapter, retain old API contracts during migration, and monitor failure/duplicate-operation rates. Rollback should disable the adapter or new capability without deleting data or breaking the human UI. Keep database and billing migrations in the product's normal release process.
