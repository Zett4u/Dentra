# DENTRA V2 — Module 2.6.1 Dry-Run Release Packaging Manifest

**Document ID:** `docs/testing/DENTRA_MODULE2_6_1_RELEASE_PACKAGING_MANIFEST.md`
**Phase:** Module 2.6.1 — Phases 3, 7 & `BLK-STG-01` (Exact File-by-File Packaging Specification)
**Branch / Local `HEAD`:** `staging` @ `65bea932a0a6c4f4e816f8250595c2eb3b22de4e` (`origin/staging` @ `91cca38a025393e5dc344a17e1f22a11aa0b969c`)
**Git Index Status:** **`0` Staged Files | `0` Commits Created | `0` Pushes (`Dry-Run Manifest Only`)**
**Date:** `2026-11-25`

---

## 1. Proposed Commit 4a — Application & Infrastructure (`9` Files, `+383` / `-61`)

**Proposed Commit Message:**  
`fix(release): enforce Option A hybrid auth boundaries, InvoiceShow TS contract, Redis log cooldown and container hardening`

| # | Exact File Path | Git State | `+` / `-` Lines | Diff & Security Review | Automated Coverage |
|---:|---|---|---|---|---|
| 1 | `app/Http/Controllers/Auth/XoftwareOAuthController.php` | Modified | `+142` / `-11` | Enforces Option A hybrid login boundary (`directLogin` blocks Central `external_identities`, `org_owner`, `platform_operator`, `patient`, `system`, inactive users, closed tenants, and unauthorized cross-tenant `tenant_id`; strips `/app/platform` & non-admin `/app/admin`; upgrades legacy hashes to Argon2id; records `auth.local_login.*` & `auth.logout.succeeded` audit events). | `DirectLoginAndLogoutTest` (`10/10`), `XoftwareSSOFlowTest` (`15/15`), `ClinicWorkforceManagementTest` (`12/12`) |
| 2 | `app/Http/Controllers/Web/FrontendFoundationController.php` | Modified | `+38` / `-4` | Prevents `setupWorkforceAccount` and `resetMemberPassword` from overwriting Central SSO, `org_owner`, `platform_operator`, `patient`, inactive, or suspended-membership (`BE-DB-P1-06`) accounts. | `DirectLoginAndLogoutTest`, `ClinicWorkforceManagementTest` Scenarios I, V, VI |
| 3 | `app/Domains/Identity/Services/ExternalIdentityService.php` | Modified | `+1` / `-1` | Provisions OIDC-created `User` rows with `'password' => null` instead of a random hash, keeping OIDC accounts strictly passwordless locally. | `Gate5CommunicationAndIntegrationTest`, `XoftwareSSOFlowTest` |
| 4 | `app/Domains/Realtime/Services/RedisStreamService.php` | Modified | `+54` / `-5` | Deduplicates repeated identical Redis-to-MySQL fallback log entries (`300s` per-signature cooldown via `static` + `file` cache) without hiding distinct errors. | `RedisStreamFallbackLoggingTest` (`1/1`) |
| 5 | `resources/js/Pages/Billing/InvoiceShow.tsx` | Modified | `+77` / `-26` | Aligns `InvoiceData` serializer fields (`tax_amount`, `total_amount`, `amount_paid`) and `resolveInvoiceFinancials()` without changing backend financial math (`BLK-STG-06`). | `tsc --noEmit`, `InvoiceShow.test.tsx` (`7/7`), `npm run build` |
| 6 | `resources/js/Pages/FollowUp/Index.tsx` | Modified | `+8` / `-1` | Excludes settled zero-balance `completed` rows from `all` tab bulk selection (`lines 208–217`). | `Stage6HardeningRegression.test.tsx` (`9/9`), `FollowUpCenterParityPhase4.test.tsx` (`8/8`) |
| 7 | `docker/nginx/default.conf` | Modified | `+17` / `-10` | Aligns static asset security headers (`DENY`, `0`, `nosniff`, `Referrer-Policy`) with Laravel `SecurityHeaders` while preserving unbuffered SSE (`X-Accel-Buffering no`). | `nginx -t` (`0`), `SecurityHeadersTest` |
| 8 | `docker/php/entrypoint.sh` | Modified | `+4` / `-3` | Fails closed (`exit 1`) on DB readiness timeout (`DB_WAIT_MAX_TRIES`) prior to `php artisan migrate --force`. | Entrypoint shell review & isolated fail-fast check |
| 9 | `config/cors.php` | Untracked (New) | `+42` / `-0` | Replaces default wildcard CORS with explicit `CORS_ALLOWED_ORIGINS` (`APP_URL` default), `supports_credentials => false`. | `SecurityHeadersTest`, `php -l` |

---

## 2. Proposed Commit 4b — Automated Tests (`14` Files, `+737` / `-91`)

**Proposed Commit Message:**  
`test(release): add Option A hybrid auth security suite and reconcile stabilization regressions`

| # | Exact File Path | Git State | `+` / `-` Lines | Purpose |
|---:|---|---|---|---|
| 1 | `tests/Feature/Auth/DirectLoginAndLogoutTest.php` | Modified | `+406` / `-20` | Full `10`-test (`95`-assertion) Option A hybrid auth & OIDC security suite (`state`, `nonce`, signature, expiry, invited local login, SSO-required blocks, cross-tenant, RBAC, logout, `429` throttle). |
| 2 | `resources/js/__tests__/InvoiceShow.test.tsx` | Modified | `+127` / `-1` | `7` tests verifying canonical/legacy `InvoiceShow` peso totals and badges. |
| 3 | `resources/js/__tests__/Stage6HardeningRegression.test.tsx` | Modified | `+109` / `-53` | `FE-S6-08` FollowUp `all` vs `pending_confirmation` bulk-selection & zero-sent warning regression. |
| 4 | `tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php` | Untracked (New) | `+33` / `-0` | Verifies `RedisStreamService` MySQL fallback and `300s` log deduplication. |
| 5 | `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php` | Modified | `+23` / `-3` | Verifies `clinic-pro` solo-practice `staff` denial (`403`) + `org_owner` chair call (`200`). |
| 6 | `tests/Feature/Appointment/AppointmentLifecycleTest.php` | Modified | `+16` / `-5` | Replaces hardcoded `'2026-11-20'` (`line 623`) & `'2026-11-25'` (`line 691`) fixtures with dynamic future weekdays. |
| 7 | `tests/Feature/Security/SecurityHeadersTest.php` | Modified | `+14` / `-0` | Asserts `/api/v1/sse` OWASP headers and non-wildcard `config/cors.php`. |
| 8 | `tests/Feature/CapabilityResolverTest.php` | Modified | `+3` / `-3` | Uses `'clinic-pro'` entitlement fixture for expired Pro read-capability check. |
| 9 | `tests/Feature/Appointment/AppointmentSchedulingTest.php` | Modified | `+1` / `-1` | Asserts `'branch_closed'` precedence on closed Sunday. |
| 10 | `tests/Feature/Appointment/RealtimeCalendarTest.php` | Modified | `+1` / `-1` | Asserts `'OUTSIDE_BRANCH_OPERATING_HOURS'` for `08:00` pre-open slot. |
| 11 | `tests/Feature/Clinical/VisitCompletionTest.php` | Modified | `+1` / `-1` | Asserts `'UNPAID'` on zero-paid finalized visit invoice (`INV-20261124-0001`). |
| 12 | `tests/Feature/Mobile/Stage9NotificationsAndSubscriptionTest.php` | Modified | `+1` / `-1` | Asserts `'Trial Plan (Unpaid)'` summary label. |
| 13 | `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` | Modified | `+1` / `-1` | Asserts `'UNAUTHORIZED_CREDENTIALER'` on non-admin self-verification attempt. |
| 14 | `tests/Feature/Staging/P0ExpiredReadOnlyAndNavigationStabilityTest.php` | Modified | `+1` / `-1` | Uses consolidated `'/app/admin/packages-services'` route in expired navigation check. |

---

## 3. Proposed Commit 4c — Documentation & Governance (`55` Markdown Files)

**Proposed Commit Message:**  
`docs(testing): record Module 2.3.2-2.6.1 stabilization, hybrid auth audit, packaging and staging runbooks`

- **Untracked Markdown Reports (`54` files):** `DENTRA_MODULE2_3_2_*` (`2`), `DENTRA_MODULE2_3_3_*` (`3`), `DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md` (`1`), `DENTRA_MODULE2_4_*.md` (`10`), `DENTRA_MODULE2_4_1_*.md` (`8`), `DENTRA_MODULE2_4_2_*.md` (`5`), `DENTRA_MODULE2_5_*.md` (`7`), `DENTRA_MODULE2_6_*.md` (`11`), `DENTRA_MODULE2_6_1_*.md` (`7`).
- **Tracked Central Execution Tracker (`1` file):** `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md`.

---

## 4. Excluded Binary Evidence (`98` PNGs — Option B Policy)

- `docs/testing/evidence/` (`15` tracked unchanged, `1` modified `04-account-menu-1440x900-desktop.png`, `82` untracked = `98` total) **must NOT be staged in Commits `4a`/`4b`/`4c`**. Archive externally per [`DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md) (`0` mismatches).

---

## 5. Dependency Order & Rollback Considerations

- **Commit Order:** `Commit 4a` -> `Commit 4b` -> `Commit 4c` (Commit `4b`'s new Option A & Redis/CORS/InvoiceShow tests depend on Commit `4a`).
- **Rollback Safety:** Zero database schema migrations were added in `4a`/`4b`/`4c`; reverting `4c`..`4a` restores `65bea93` cleanly without schema drift.
