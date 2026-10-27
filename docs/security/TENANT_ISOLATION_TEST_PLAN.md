# Tenant Isolation and Integration Security Test Plan

**Status:** DRAFT. **No test in this plan has been executed by this audit.** "Exists" means the test file exists in the repo, not that it passes. Baseline (`docs/qa/BASELINE_TEST_RESULTS.md`): 145 passed, 7 failed.

**Rules:** never weaken tenant isolation to make a test pass; use synthetic data only; run against a throwaway MySQL 8.4 as in the baseline harness; no real credentials.

## 1. Existing DENTRA coverage (files exist, from directory listing)

| Area | Test file |
|---|---|
| Tenant isolation | `tests/Feature/TenantIsolationTest.php`, `Patient/PatientTenantIsolationTest.php` |
| Branch isolation | `BranchIsolationTest.php` |
| Queue | `Security/QueueWorkerTenantIsolationTest.php` |
| Push / SSE | `Runtime/PushSubscriptionTenantIsolationTest.php`, `Runtime/SseReconciliationAuthorityTest.php` |
| Documents | `Security/MedicalDocumentSecurityTest.php` (baseline failure: fixture lacks `joined_at`) |
| Authorization | `AuthorizationPolicyTest.php`, `CapabilityResolverTest.php`, `Patient/PatientAuthorizationTest.php` |
| Subscription | `SubscriptionEffectiveAccessTest.php` |
| Support access | `Security/SupportAccessBoundaryTest.php` |
| Webhook | `Security/WebhookSecurityTest.php` (2 baseline failures, HTTP 500) |
| Identity | `Gate5CommunicationAndIntegrationTest.php` (3 baseline failures) |

## 2. New and extended tests **[P]**

Priority: **P0** blocks any release of the integration; **P1** before pilot.

### A. Tenant boundary

| ID | Pri | Scenario | Expected |
|---|---|---|---|
| TI-01 | P0 | Request with `X-Tenant-Id`/`?tenant_id=`/body `tenant_id` of another tenant | Ignored; context from session only |
| TI-02 | P0 | User with memberships in A and B reads patient of B while active tenant A | 404/403, no data |
| TI-03 | P0 | Reflection test: every model with `tenant_id` column uses `BelongsToTenant` (or is explicitly allow-listed) | Fails the build on a new unscoped model |
| TI-04 | P0 | Query without `TenantContext` on scoped model | `RuntimeException` (fail closed) |
| TI-05 | P0 | Create model with foreign `tenant_id` while context set | Exception (exists in trait; add test if missing) |
| TI-06 | P0 | Raw `DB::table()` usage lint over `app/` | Allow-list only; reviewed |
| TI-07 | P1 | Branch user of branch 1 reads branch 2 data | Denied unless org-admin bypass |
| TI-08 | P0 | Switch tenant endpoint to tenant without membership / suspended membership / closed tenant | 403; session unchanged |
| TI-09 | P0 | After switch, cache keys for old tenant not served | Keys include `tenant_id`; flush verified |

### B. Org ↔ tenant link

| ID | Pri | Scenario | Expected |
|---|---|---|---|
| TI-10 | P0 | Assertion/webhook for unmapped `organization_uuid` | Rejected, no tenant created, audited |
| TI-11 | P0 | Assertion for org X presented while resolving tenant Y | Rejected (`x_organization_uuid` ≠ link) |
| TI-12 | P0 | Valid OIDC login for org-member without local membership | Denied; **no** membership auto-created |
| TI-13 | P0 | Login submits arbitrary `tenant_id` | Ignored. Regression for F1 |
| TI-14 | P1 | Two tenants try to claim same `xoftware_org_uuid` | Unique constraint |

### C. Storage, cache, queue

| ID | Pri | Scenario | Expected |
|---|---|---|---|
| TI-15 | P0 | Signed document URL replayed by another user or tenant | 403 (partly exists) |
| TI-16 | P0 | Path traversal / other-tenant prefix in document path | Rejected |
| TI-17 | P0 | Queued job for suspended tenant | Fails closed (extend `ReResolveTenantStateMiddleware`) |
| TI-18 | P0 | Job serialized in tenant A processed after context switch in worker | Context from job tenant only; cleared in `finally` |
| TI-19 | P1 | Octane request sequence A then B | No context leakage (`FlushContextListener`) |

### D. OIDC (adversarial list from Gate 6, mapped)

| ID | Pri | Scenario |
|---|---|---|
| TI-20 | P0 | Invalid/missing `state`; replayed `state` |
| TI-21 | P0 | Invalid `nonce` |
| TI-22 | P0 | PKCE mismatch (wrong `code_verifier`) |
| TI-23 | P0 | Replayed authorization code |
| TI-24 | P0 | Wrong `iss`; wrong `aud`; wrong `azp` |
| TI-25 | P0 | `alg=none`, HS256, RS256 signed with public key as HMAC, any non-EdDSA |
| TI-26 | P0 | Invalid signature; expired; `iat` beyond skew |
| TI-27 | P0 | Unknown `kid` → one JWKS refresh → accept if present, else deny |
| TI-28 | P0 | JWKS unreachable → deny login |
| TI-29 | P0 | Email collision with existing local user → no auto-link |
| TI-30 | P0 | Inactive Xoftware identity / org `status!=active` in claims |
| TI-31 | P0 | Suspended tenant; expired subscription |
| TI-32 | P0 | Session idle timeout; absolute timeout |
| TI-33 | P0 | Privileged action with stale revalidation |
| TI-34 | P1 | Missing/wrong client credentials |
| TI-35 | P0 | Test seam absent: `mock_auth_code` cache entry has no effect in production env (F2) |
| TI-36 | P0 | Boot fails when integration enabled and secrets/config missing (no fallbacks, F3) |

### E. Entitlement and webhook

| ID | Pri | Scenario | Expected |
|---|---|---|---|
| TI-40 | P0 | Assertion with bad signature / wrong `aud` / expired / `token_use` mismatch / replayed `jti` | Rejected; mirror unchanged |
| TI-41 | P0 | No mirror row | Not entitled (deny by default) |
| TI-42 | P0 | Mirror stale beyond max, no lease | Read-only, never full access |
| TI-43 | P0 | Each Xoftware status → expected DENTRA state (table in subscription doc) incl. unknown value → deny |
| TI-44 | P0 | Webhook forged, wrong timestamp, wrong signature scheme | 401, no side effect |
| TI-45 | P0 | Duplicate delivery after success → 200 no-op; after `failed` → reprocessed (F6) |
| TI-46 | P0 | Out-of-order events (older `occurred_at` after newer) | Final state from verified pull, not event order |
| TI-47 | P0 | Webhook body asserts `status=active` but assertion says `suspended` | `suspended` wins |
| TI-48 | P1 | Limit enforcement: concurrent branch creation at limit | Exactly limit, row lock |
| TI-49 | P1 | `tenant.provisioned` webhook | No tenant creation |

### F. Authorization after OIDC

| ID | Pri | Scenario | Expected |
|---|---|---|---|
| TI-50 | P0 | Xoftware role `owner` for non-member of DENTRA tenant | No access |
| TI-51 | P0 | Xoftware role never yields `doctor` capability | Only local grant |
| TI-52 | P0 | Local membership suspended, valid token | 403 on next request |
| TI-53 | P1 | Platform superadmin at Xoftware | Zero DENTRA privileges |
| TI-54 | P0 | Last-owner demotion/removal concurrent | One succeeds, tenant never ownerless |

## 3. Reference tests worth porting as specification (read-only, in Xoftware)

`Step13B1TenantIsolationSecurityTest`, `Phase03FTenantAdministrationTest` (TC-03F-07..24), `OAuthCallbackSecurityTest`, `ClinicXSessionAndRoleSecurityTest`, `SubscriptionSecurityClosureTest`, `WebhookSecurityTest`, `MysqlLastOwnerConcurrencyTest`, `tests/interop/test_adversarial_security.php`, `tests/satellite_reference_app/test_security_audit_gate4.php`. Port the **scenarios**, not the code, because the models differ.

## 4. Execution

1. Reproduce baseline in the harness (`docs/qa/harness/Dockerfile`) and triage the 7 failures first (ticket S0-04), because five are in code this plan replaces.
2. Add P0 tests as failing tests before each implementation ticket (test-first).
3. CI gate: all P0 pass, TI-03 and TI-06 lint green, `composer audit` tracked.
4. Evidence: record exact command, exit code, counts in `docs/qa/REGRESSION_REPORTS.md`. Never mark an unrun test as passed.
