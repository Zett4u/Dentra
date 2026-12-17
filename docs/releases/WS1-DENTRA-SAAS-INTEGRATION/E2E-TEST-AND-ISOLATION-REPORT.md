# E2E Test & Tenant Isolation Report (Phases C & F)

**Branch / Worktree:** `feat/ws1-020-dentra-saas-oidc-entitlement-parity` (`/home/zendrick/projects/Clinic-ws1-020`)
**Base Commit:** `48ec9b3aeddbdd43327eff0007f58a3f3e819609`

---

## 1. Automated Verification Summary

| Check | Command Scope | Result |
| --- | --- | --- |
| PHP Syntax (`php -l`) | Modified PHP application files and all test files | `No syntax errors detected` (`LINT_OK`) |
| PHPUnit Full Suite | Complete repository (`dentra-s0-mysql` + `dentra-s0-redis`) | `OK (1270 tests, 11702 assertions)` — 0 failures, 0 errors, 0 skipped |
| Dedicated CR-2026-12-17-02 Parity Suite | `DentraSaasOidcEntitlementParityTest` + `XoftwareJwtValidatorHardeningTest` + `XoftwarePricingClientTest` | Passed inside full 1,270-test run (`WS1-01`..`WS1-06` assertions green) |
| TypeScript Compiler | `./node_modules/.bin/tsc --noEmit --skipLibCheck` | Exit `0` |
| Production Bundle Build | `./node_modules/.bin/vite build` | `✓ built in 18.69s` (3625 modules) |
| Frontend Unit / Integration Tests | `./node_modules/.bin/vitest run --pool=forks` | `Test Files 69 passed (69)`, `Tests 445 passed (445)` |
| Headless Chromium Playwright Check | Corporate `/` + `/login` + PKCE authorize redirect against local server `http://127.0.0.1:8095` | `HTTP_UP=200`, `ROOT_HAS_STAGING=false`, `SSO_BTN=true`, redirect to `https://xoftwarex.com/oauth/authorize` with `code_challenge_method=S256` and `client_id=dentra-prod-public-client` |

---

## 2. Multi-Tenant & Boundary Isolation Checks Verified

- **OIDC Cross-Tenant & Cross-Deployment Claims:** `CentralEntitlementClient` rejects tokens where `token_use` mismatches expected type, `x_organization_uuid` mismatches the queried clinic organization, or `x_deployment_uuid` mismatches the active deployment.
- **Revoked Offline Leases:** Explicit `4xx` responses or `is_authorized=false` immediately evict cached assertions and offline leases; offline leases fallback only during transient `5xx` / network failures and expire strictly at their JWT `exp`.
- **Multi-Organization Member Revocation:** `WebhookController` (`organization.member.removed`, `organization.member.suspended`) deactivates `TenantMembership` and `BranchMembership` strictly on the webhook's resolved `tenant_id`, preserving active memberships in unrelated tenants while revoking tokens/sessions/SSE when no active memberships remain.
- **Legacy Test Fixture Hygiene:** Because `WS1-05` removed the 14-day unsubscribed trial grant on bare `Tenant::create(...)` rows, 55 pre-existing non-subscription clinical test suites explicitly use `Tests\Concerns\SeedsOperationalClinicSubscription` and 19 existing test subscription fixtures specify explicit plan entitlements. Zero test-only shortcuts were added to production code (`app/`).
