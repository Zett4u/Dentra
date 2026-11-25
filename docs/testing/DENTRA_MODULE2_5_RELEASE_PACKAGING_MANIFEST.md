# DENTRA V2 — Module 2.5 Release Packaging Manifest

**Document ID:** `docs/testing/DENTRA_MODULE2_5_RELEASE_PACKAGING_MANIFEST.md`
**Phase:** Module 2.5 — Workstreams A & C (Forensic Git Inventory & Commit Packaging Plan)
**Branch / Local `HEAD`:** `staging` @ `65bea932a0a6c4f4e816f8250595c2eb3b22de4e` (`origin/staging` @ `91cca38a025393e5dc344a17e1f22a11aa0b969c`)
**Date:** `2026-11-25`
**Git Staging / Commit Status:** **`0` Staged Files | `0` Commits Created (Awaiting Explicit Owner Authorization)**

---

## 1. Existing Verified Local Commits (Intact & Untouched)

1. `ea78045e96db43b93ad80f351fd41872b51166d4` — `fix(auth): enforce unpaired OIDC trial cap and preserve commercial denial codes` (`XoftwareOAuthController.php`, `FrontendFoundationController.php` hunk 1, `AutomaticClinicOnboardingTest.php`, `Module1AuthOnboardingSubscriptionTest.php`, `01-auth-onboarding-unpaid-subscription.spec.ts`)
2. `88cc623458f9b5993e047e9a5b45836ee10bab20` — `feat(workforce): harden dentist verification UI, permission gating, and dev fixture isolation` (`FrontendFoundationController.php`, `DentistCredentialsModal.tsx`, `WorkforceStaffCard.tsx`, `Doctors.tsx`, `Workforce.tsx`, `DentistVerificationRemediation.test.tsx`, `Module2ContextRbacVerificationEntitlementsTest.php`, `02-context-rbac-verification-entitlements.spec.ts`)
3. `65bea932a0a6c4f4e816f8250595c2eb3b22de4e` — `docs(testing): record Module 1-2 acceptance, Module 2.1-2.3 readiness and UAT runbooks` (`24` Markdown docs)

---

## 2. Clean Packaging Groups (A–E Classification)

### Group A — Application Code & Infrastructure Configuration (`6` Files)
| File | Git State | Purpose & Safety Audit |
|---|---|---|
| `resources/js/Pages/Billing/InvoiceShow.tsx` | Modified | Aligns `InvoiceData` serializer types (`tax_amount`, `total_amount`, `amount_paid`), adds `resolveInvoiceFinancials()`, fixes `tsc` exit `0`. No calculation changes. |
| `resources/js/Pages/FollowUp/Index.tsx` | Modified | Excludes settled zero-balance `completed` rows from `all` bulk selection (`line 209-217`). |
| `app/Domains/Realtime/Services/RedisStreamService.php` | Modified | Adds `300s` per-signature fallback log cooldown (`static` + `file` cache); preserves MySQL fallback and real error reporting. |
| `docker/nginx/default.conf` | Modified | Removes conflicting `SAMEORIGIN` / `X-XSS-Protection "1; mode=block"`, aligns static locations (`DENY`, `0`, `nosniff`), preserves Laravel `SecurityHeaders` as single source on PHP/SSE. |
| `docker/php/entrypoint.sh` | Modified | Exits `1` before `migrate --force` on DB readiness timeout (`DB_WAIT_MAX_TRIES` configurable, default `30`). |
| `config/cors.php` | Untracked (New) | Replaces implicit wildcard CORS with explicit `CORS_ALLOWED_ORIGINS` (`APP_URL` default), `supports_credentials => false`. |

*Secret/Debug Scan:* `0` `dd()`, `dump()`, `console.log`, hardcoded credentials, or temporary debug bypasses in Group A.

### Group B — Automated Tests (`13` Files)
| File | Git State | Purpose & Coverage |
|---|---|---|
| `resources/js/__tests__/InvoiceShow.test.tsx` | Modified | Expands `InvoiceShow` suite to `7` tests (`total_amount`/`amount_paid`, zero/partial/full/nullable totals). |
| `resources/js/__tests__/Stage6HardeningRegression.test.tsx` | Modified | Reconciles `FE-S6-08` across `all` (completed disabled) and `pending_confirmation` (confirmed disabled + `sent === 0` warning toast). |
| `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php` | Modified | Updates Pro clinic fixture (`clinic-pro`) and verifies solo-practice `staff` denial (`403`) + `org_owner` chair call (`200`). |
| `tests/Feature/Security/SecurityHeadersTest.php` | Modified | Tests `/api/v1/sse` OWASP headers (`DENY`, `0`, `nosniff`) and non-wildcard `config/cors.php`. |
| `tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php` | Untracked (New) | Verifies MySQL null fallback and `300s` log deduplication under mocked Redis failure. |
| `tests/Feature/Appointment/AppointmentLifecycleTest.php` | Modified | Replaces hardcoded past `'2026-11-20'` slot fixture with dynamic future weekday (`FIXTURE DEFECT`). |
| `tests/Feature/Appointment/AppointmentSchedulingTest.php` | Modified | Aligns closed Sunday expectation to `'branch_closed'` (`APPROVED BUSINESS RULE`). |
| `tests/Feature/Appointment/RealtimeCalendarTest.php` | Modified | Aligns `08:00` pre-open rejection expectation to `'OUTSIDE_BRANCH_OPERATING_HOURS'` (`APPROVED BUSINESS RULE`). |
| `tests/Feature/CapabilityResolverTest.php` | Modified | Updates expired Pro read fixture to `clinic-pro` with `'clinic_billing'` (`FIXTURE DEFECT`). |
| `tests/Feature/Clinical/VisitCompletionTest.php` | Modified | Aligns unpaid visit completion expectation `'NO CHARGE'` -> `'UNPAID'` (`APPROVED BUSINESS RULE`). |
| `tests/Feature/Mobile/Stage9NotificationsAndSubscriptionTest.php` | Modified | Aligns trial badge expectation `'Trial Plan'` -> `'Trial Plan (Unpaid)'` (`APPROVED BUSINESS RULE`). |
| `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` | Modified | Aligns verify exception assertion to `'UNAUTHORIZED_CREDENTIALER'` (`APPROVED BUSINESS RULE`). |
| `tests/Feature/Staging/P0ExpiredReadOnlyAndNavigationStabilityTest.php` | Modified | Replaces legacy redirecting `'/app/billing/packages'` route with `'/app/admin/packages-services'` (`APPROVED BUSINESS RULE`). |

### Group C — Documentation & Acceptance Reports (`36` Untracked + `1` Updated Tracker)
- Pre-2.5 Stabilization Docs (`24`): `DENTRA_MODULE2_3_2_*` (`2`), `DENTRA_MODULE2_3_3_*` (`3`), `DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md` (`1`), `DENTRA_MODULE2_4_*.md` (`10`), `DENTRA_MODULE2_4_1_*.md` (`8`)
- Module 2.4.2 Audit Reports (`5`): `DENTRA_MODULE2_4_2_*.md` (`5`)
- Module 2.5 Acceptance Reports (`7` + updated `DENTRA_MODULE_EXECUTION_REPORT.md`): `DENTRA_MODULE2_5_*.md` (`7`)

### Group D — Binary Screenshot Evidence (`98` PNGs — Excluded From Git Code Commits)
- `98` PNGs under `docs/testing/evidence/` (`15` tracked unchanged, `1` modified `04-account-menu-1440x900-desktop.png`, `82` untracked) preserved per Option B external archive policy (`0` deleted, `0` overwritten).

### Group E — Untouched Baseline & Policy-Conflict Files (`Do Not Modify Without Separate Approval`)
- `DirectLoginAndLogoutTest.php` (`#4` & `#5` — `POLICY CONFLICT` awaiting Owner decision on hybrid local password vs. strict SSO-only)
- All clinical/financial domain calculators (`CompleteClinicalEncounterAction`, `RecordPaymentTransactionAction`, `BillingInvoiceController`)
- `CapabilityResolverService.php` & `QueueTicketController.php`

---

## 3. Proposed Commit Sequence (Awaiting Owner Authorization — Zero Commits Created)

1. **Commit 4a — `fix(stabilization): resolve InvoiceShow TypeScript contract, FollowUp selection, Redis cooldown, headers, CORS and entrypoint`**
   - Paths: Group A (`6` files)
2. **Commit 4b — `test(reconciliation): update stabilization regression tests and approved legacy assertions`**
   - Paths: Group B (`13` files)
3. **Commit 4c — `docs(testing): record Module 2.3.2-2.5 verification, audit, and transition reports`**
   - Paths: Group C Markdown reports + `DENTRA_MODULE_EXECUTION_REPORT.md` (strictly excluding `docs/testing/evidence/**/*.png`)
4. **Option B Evidence Archive (No App Commit):** Upload `98` PNGs (`docs/testing/evidence/`) to owner-provisioned external archive with [`DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md).
