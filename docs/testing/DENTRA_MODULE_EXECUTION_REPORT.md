# DENTRA V2 — Module-by-Module Functional Acceptance Execution & Final Remediation Report

**Document ID:** `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md`  
**Campaign:** Legacy-First Master Acceptance, Playwright E2E & Xoftware X Integration Campaign  
**Current Execution Gate:** **Phase 5 — Module 2 `HUMAN APPROVED — LOCAL ACCEPTANCE` (2026-11-24; Staging Readiness Preparation Only; Staging Deploy Not Authorized; Module 1 Human Approved; Module 3 Strictly Locked)**
**Date:** 2026-11-24

> [!IMPORTANT]
> **Critical Change Control & UI Protection Compliance:**
> - **UI Modification Scope:** Module 1 and initial Module 2 automated acceptance executed with zero React/TSX or CSS changes. Subsequently, during Clinic Owner staging testing, narrow local Workforce/Doctor Verification UI additions (`resources/js/Components/Admin/DentistCredentialsModal.tsx`, `resources/js/Pages/Admin/Workforce.tsx`, `resources/js/Components/Workforce/WorkforceStaffCard.tsx`) were added locally, and [`resources/js/Pages/Admin/Doctors.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Admin/Doctors.tsx) was updated during Module 2.1 remediation (`REM-MOD02-01..06`). These 4 UI files + local tests have received **`HUMAN APPROVED — LOCAL ACCEPTANCE`** (2026-11-24), and remain uncommitted and undeployed pending explicit staging deployment authorization (see [`DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md)).
> - **Preserved Financial Forensic Evidence:** All 7 preserved forensic records (`invoices.id = 5` / `INV-20261124-0001`, `invoice_items.id = 3`, `payment_transactions.id = 3` / `PAY-20261124-0001`, `package_payments.id = 3`, `patient_packages.id = 1`, `patient_visits.id = 25`, and `security_audit_events.id = 4451`) remain 100% untouched in MySQL (`clinic_v2_testing`).
> - **Sequential Gate Enforced:** Module 1 is `HUMAN APPROVED`. Module 2 is **`HUMAN APPROVED — LOCAL ACCEPTANCE`** (Staging Deployment: `NOT AUTHORIZED`; Owner Staging UAT: `PENDING`). Modules 3–11 remain strictly **`LOCKED / NOT AUTHORIZED / NOT TESTED`**.

---

## PART I — PHASE 4 MODULE 1 EXECUTION & SUBSCRIPTION DEFECT REPAIRS (`DEF-SUB-01..03`)

| Defect ID | Severity | Exact Root Cause & File/Line | Minimal Backend Fix Implemented (Zero UI Redesign) | Proving Automated Tests |
|---|---|---|---|---|
| **`DEF-SUB-01`** | **P0** | `app/Http/Controllers/Web/FrontendFoundationController.php:3259–3273` (`establishDevSession` at `POST /dev/session-login`) hardcoded `TenantSubscription::firstOrCreate(['tenant_id' => $tenant->id], ['plan_code' => 'dentra_pro', 'status' => SubscriptionState::ACTIVE, ...])`, silently fabricating an active paid `dentra_pro` subscription on fresh local dev accounts without any Xoftware X commercial assertion or payment. | Updated `establishDevSession()` so a fresh dev tenant defaults to an explicit bounded 14-day **`TRIAL`** (`plan_code = 'trial'`, `status = SubscriptionState::TRIAL`), while accepting explicit deterministic test parameters (`plan_code`, `subscription_status`) on the isolated `dentra-dev-clinic` sandbox tenant when local E2E tests specifically verify `trial`, `clinic-starter`, `expired`, `suspended`, or `dentra_pro`. | • PHPUnit: `Module1AuthOnboardingSubscriptionTest::test_def_sub_01_unpaid_or_dev_account_never_fabricates_paid_active_pro_subscription`<br>• Playwright: `PW-MOD01-03` |
| **`DEF-SUB-02`** | **P0** | 1. `app/Domains/Tenant/Services/TenantProvisioningService.php:87` defaulted a missing `plan_code` to `'clinic-pro'` (`$assertionData['plan_code'] ?? 'clinic-pro'`).<br>2. `TenantProvisioningService.php:94–102` mapped unknown/unlisted `commercial_status` values to `default => SubscriptionState::ACTIVE`.<br>3. `app/Http/Middleware/HandleInertiaRequests.php:407,455` (`formatPlanLabel`) formatted any `plan_code` containing `'pro'` as `'Pro Plan'` even when `$subState === SubscriptionState::TRIAL` (an unpaid trial). | 1. In `TenantProvisioningService.php` & `CentralEntitlementClient.php`: Explicitly reject provisioning (`ERR_SUBSCRIPTION_PAYMENT_REQUIRED`) when `commercial_status` or `payment_status` is `'unpaid'`, `'pending_payment'`, `'incomplete'`, `'payment_failed'`, `'none'`, or `'free'`. Removed `'clinic-pro'` default fallback (defaults missing `plan_code` to `'trial'` when `commercial_status === 'trial'`, else `'clinic-starter'`, and maps unknown status to `SubscriptionState::SUSPENDED`).<br>2. In `HandleInertiaRequests.php`: Passed `$subState` into `formatPlanLabel($planCode, $subState)` and added `is_paid` / `is_trial` flags to `subscriptionSummary`. When `$subState === SubscriptionState::TRIAL`, `plan_label` renders **`Trial Plan (Unpaid)`** or **`Pro Trial (Unpaid)`** — never **`Pro Plan`**. | • PHPUnit: `Module1AuthOnboardingSubscriptionTest::test_def_sub_02_missing_plan_code_and_trial_or_pending_payment_states_are_never_displayed_as_paid_pro`<br>• Playwright: `PW-MOD01-03 & PW-MOD01-04` (all 6 viewports) |
| **`DEF-SUB-03`** | **P0** | `app/Http/Controllers/Auth/XoftwareOAuthController.php:878–899` (`reconcileExistingTenantSubscriptionFromLogin`): When M2M pairing was unpaired/offline, the OIDC organization claim fallback read `$claimPlanCode = $orgClaim['plan_code']` and created/updated `TenantSubscription` with `SubscriptionState::ACTIVE` without verifying `commercial_status`, `payment_status`, or monotonic `subscription_version` ordering. | Updated `reconcileExistingTenantSubscriptionFromLogin()` to:<br>1. Reject unpaired OIDC claim fallback if `commercial_status` or `payment_status` is `'unpaid'`, `'pending'`, `'pending_payment'`, `'incomplete'`, `'payment_failed'`, `'failed'`, `'none'`, or `'free'`, or if an explicit valid `commercial_status` is absent.<br>2. Enforce monotonic `subscription_version` checks in both M2M and OIDC claim paths so a stale login token never overwrites a newer authoritative webhook version.<br>3. Cap unpaired initial fallback strictly at `SubscriptionState::TRIAL` or `SubscriptionState::SUSPENDED` (never paid `ACTIVE`; see `REV-MOD01-01` in Part III). | • PHPUnit: `Module1AuthOnboardingSubscriptionTest::test_def_sub_03_unpaired_oidc_claim_fallback_enforces_commercial_status_and_version_ordering`<br>• Playwright: `PW-MOD01-03 & PW-MOD01-04` |

---

## PART II — FINAL INDEPENDENT REVIEW FINDINGS (SECTIONS 1–8)

### 1. Development Login Security (`POST /dev/session-login`) (`PASS`)
- **Route (`routes/web.php:82`):** `Route::post('/dev/session-login', [FrontendFoundationController::class, 'establishDevSession'])->name('dev.session.login');`
- **Hard Guard (`FrontendFoundationController.php:3216` & `3600–3603`):**
  ```php
  public function establishDevSession(Request $request): RedirectResponse
  {
      abort_unless($this->isDevAuthAllowed(), 404);
  ...
  private function isDevAuthAllowed(): bool
  {
      return app()->environment(['local', 'testing']) && config('app.debug') === true;
  }
  ```
- **Proof:** In `production` or `staging` (or whenever `APP_DEBUG=false`), `POST /dev/session-login` immediately aborts with **`HTTP 404 Not Found`** at the first statement of `establishDevSession()` before reading any request parameters. Even in `local`/`testing`, it is hard-scoped to `slug = 'dentra-dev-clinic'` and `dev.{$role}@dentra.local`, defaults fresh dev tenants to a 14-day `TRIAL` (`plan_code = 'trial'`), and never overwrites an existing subscription unless explicit test parameters are supplied in `local`/`testing`.

### 2. Investigation of Earlier Failed Verification Command (`PASS`)
- **Original Command That Exited with Code `1`:** `docker exec dentra-s0-mysql mysql -u root -proot clinic_v2_testing -e "..."` failed with `ERROR 1045 (28000): Access denied for user 'root'@'localhost' (using password: YES)` because the MySQL container does not use `root` as the password for `root@localhost`.
- **Follow-Up Command Typo Explanation:** A subsequent `php artisan tinker` command queried `payment_transactions` for column `transaction_number` instead of the actual schema column `payment_number`.
- **Complete Verified Rerun (`Exit Code 0`):** Re-executed via `docker exec dentra-web php artisan tinker` using exact schema column names across all 7 preserved forensic records (`invoices.id = 5`, `invoice_items.id = 3`, `payment_transactions.id = 3`, `package_payments.id = 3`, `patient_packages.id = 1`, `patient_visits.id = 25`, `security_audit_events.id = 4451`). All 7 rows returned 100% intact with unmodified `updated_at = 2026-11-24 07:29:18` / `07:29:19` timestamps.

---

## PART III — RESOLUTION OF MODULE 1 REVIEW OBSERVATIONS (`REV-MOD01-01`, `REV-MOD01-02`, `REV-MOD01-03`)

### 1. `REV-MOD01-01`: OIDC Commercial Authority & Unpaired M2M Fallback Remediation (`PASS`)

#### 1.1 Contractual Authority Inspection
We inspected the locked integration contracts across the repository and Obsidian Command Center:
- `03-Shared-Integration/Contract-Boundaries.md`: *"Central organization and subscription lifecycle (Owner: WS2, Consumer: WS1): Signed, authenticated event/API; replay-safe. Plan entitlements, seat counts, expired/grace status: Server-authoritative, correct org/tenant scope."*
- `03-Shared-Integration/Change-Requests/CR-2026-11-10-02-satellite-administrative-pairing-and-mutual-enrollment.md` (§1): Explicitly decouples **(2) First-Party SSO / OIDC** (user interactive authentication) from **(3) Webhook Signing** (inbound HMAC-SHA256 / Ed25519 lifecycle events) and **(4) Machine-to-Machine Cryptographic Trust** (`CentralEntitlementClient` -> `/api/v1/satellite/entitlements/assert` signed with Ed25519).
- `03-Shared-Integration/Change-Requests/CR-2026-11-24-01-standardize-subscription-plan-code-and-oidc-claims.md` (§1.3 & §3.2): Documents that `plan_code` and `subscription_status` inside the OIDC ID Token `organizations` array are an **optimization hint to trigger an immediate M2M entitlement assertion sync on login** — **NOT** an independent commercial entitlement authority when M2M pairing is unavailable.

#### 1.2 Contractual Determination & Safeguards Implemented
Because the Xoftware X contract establishes **M2M `/api/v1/satellite/entitlements/assert`** and **signed `/api/v1/webhooks/xoftware` events** as the sole authoritative commercial entitlement channels (while OIDC ID tokens are user identity assertions), an unpaired or offline M2M state **must not** allow an OIDC claim to bootstrap a paid `SubscriptionState::ACTIVE` or `GRACE_PERIOD` subscription.

We updated [XoftwareOAuthController.php](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L943-L996) (`reconcileExistingTenantSubscriptionFromLogin`) to enforce all 5 safeguards:
1. **Unpaired Initial Bootstrap Restricted to `TRIAL` or `SUSPENDED`:** When M2M assertion is unavailable/unpaired and `$existingSub === null`, `'active'`, `'trial'`, and `'past_due'` OIDC claims are capped strictly at `SubscriptionState::TRIAL` (`plan_code = 'trial'`, bounded to 14 days), while `'suspended'`, `'expired'`, `'cancelled'`, or unknown states map to `SUSPENDED` / `EXPIRED` / `CANCELLED`. An unpaired OIDC claim can **never** create a paid `SubscriptionState::ACTIVE` subscription.
2. **Existing Legitimate Paid Subscriptions Preserved During Temporary M2M Outages:** When `$existingSub !== null` (e.g., an already-verified paid `ACTIVE` subscription established via M2M or webhook), a temporary M2M outage during OIDC login does **not** downgrade or overwrite the existing paid subscription unless the signed OIDC claim carries a newer `subscription_version` explicitly signaling an administrative restriction (`'suspended'`, `'expired'`, `'cancelled'`).
3. **Monotonic `subscription_version` Protection Preserved:** Stale or unversioned claims (`$claimVersion === null || $claimVersion < $currentVersion`) never overwrite an existing subscription.
4. **Proving PHPUnit Tests (`Module1AuthOnboardingSubscriptionTest::test_def_sub_03_unpaired_oidc_claim_fallback_enforces_commercial_status_and_version_ordering`):**
   - **Case A:** Unpaired OIDC claim with `payment_status = 'unpaid'` -> `0` subscription rows created (`PASS`).
   - **Case B:** Unpaired OIDC claim lacking explicit `commercial_status` -> `0` subscription rows created (`PASS`).
   - **Case B2 (`REV-MOD01-01`):** Unpaired OIDC claim with `commercial_status = 'active'` and `plan_code = 'clinic-pro'` when `$existingSub === null` -> capped strictly at `SubscriptionState::TRIAL` (`plan_code = 'trial'`), never paid `ACTIVE` (`PASS`).
   - **Case C:** Stale OIDC claim (`subscription_version = 4`, `ACTIVE`) against existing webhook state (`subscription_version = 5`, `SUSPENDED`) -> ignored, remains version `5` `SUSPENDED` (`PASS`).
   - **Case D (`REV-MOD01-01`):** Existing legitimate paid `ACTIVE` (`clinic-pro`, version `5`) subscription is preserved intact during temporary M2M unavailability (`PASS`).

---

### 2. `REV-MOD01-02`: Preservation of Specific Commercial Denial Error Codes (`PASS`)

- **Backend Fix ([XoftwareOAuthController.php:359–370](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L359-L370) & `exchangeCode` [lines 1148–1162](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L1148-L1162), plus [FrontendFoundationController.php:58–61](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L58-L61)):**
  - When `resolveTenantAndRole()` denies access with `ERR_SUBSCRIPTION_PAYMENT_REQUIRED` or `ERR_NO_CLINIC_ENTITLEMENT`, `callback()` and `exchangeCode()` now preserve `$denialReason` (`ERR_SUBSCRIPTION_PAYMENT_REQUIRED` or `ERR_NO_CLINIC_ENTITLEMENT`) as the top-level `'error'` key (as well as `'denial_reason'`) alongside the human-readable `'error_description'`, while keeping `'UNAUTHORIZED_TENANT'` for general non-commercial membership denials.
  - Added `'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'` to `FrontendFoundationController::ALLOWED_LOGIN_ERROR_CODES` so `/login` accepts and renders the error description cleanly with **zero changes to `LoginNotice.tsx`**.
- **Proving Tests:**
  - PHPUnit `Module1AuthOnboardingSubscriptionTest::test_rev_mod01_02_oidc_callback_preserves_specific_commercial_denial_error_codes` (`PASS`): Verifies `GET /auth/xoftware-callback` flashes `error = 'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'` when Central asserts `pending_payment` and `error = 'ERR_NO_CLINIC_ENTITLEMENT'` when Central asserts no commercial contract.
  - PHPUnit `AutomaticClinicOnboardingTest::test_owner_with_no_commercial_entitlement_receives_truthful_subscription_required_denial` (`PASS`): Verifies `ERR_NO_CLINIC_ENTITLEMENT` on `403` entitlement denial.
  - Playwright `PW-MOD01-02` (`PASS`): Verifies `/login?error=ERR_SUBSCRIPTION_PAYMENT_REQUIRED` and `/login?error=ERR_NO_CLINIC_ENTITLEMENT` render cleanly with zero console/page errors and zero horizontal overflow.

---

### 3. `REV-MOD01-03`: Full 6-Viewport Responsive Playwright Verification Across All Subscription States & Account Menu (`PASS`)

We expanded [tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts](file:///home/zendrick/projects/Clinic/tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts) so that **every single subscription state** and **the account menu / clinic & branch context drawer** are tested across **all 6 required viewports** (`360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1440x900`) with zero UI changes:
- At desktop & tablet viewports (`768x1024`, `1024x768`, `1440x900`), the test verifies the topbar `SubscriptionBadge` (`[data-testid="subscription-indicator"]`).
- At mobile viewports (`360x800`, `390x844`, `430x932`), the test verifies the mobile header countdown pill (`[data-testid="mobile-subscription-days"]`), opens the account menu (`[data-testid="user-menu-button"]`), verifies the mobile `SubscriptionBadge` inside `[data-testid="user-menu-panel"]`, checks `0px` horizontal overflow, and captures a dedicated screenshot for every state × viewport combination.

#### Complete 6-Viewport Playwright Execution Matrix (`4 passed in 46.9s, 0 failed, 0 skipped, 0 console/page errors`)

| Scenario / State | `360x800` | `390x844` | `430x932` | `768x1024` | `1024x768` | `1440x900` | Screenshot Evidence (`docs/testing/evidence/module-01/`) |
|---|---|---|---|---|---|---|---|
| **1. Login Page UI & OIDC Controls (`PW-MOD01-01 & 07`)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `01-login-360x800-mobile-sm.png` .. `01-login-1440x900-desktop.png` (6 files) |
| **2. Trial Plan (Unpaid) (`Trial Plan (Unpaid) · Trial`)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `03a-trial-unpaid-360x800-mobile-sm.png` .. `03a-trial-unpaid-1440x900-desktop.png` (6 files) |
| **3. Pro Trial (Unpaid) (`Pro Trial (Unpaid) · Trial`)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `03b-pro-trial-unpaid-360x800-mobile-sm.png` .. `03b-pro-trial-unpaid-1440x900-desktop.png` (6 files) |
| **4. Starter Plan (`Starter Plan · Active`, `/app/billing` -> `403`)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `03c-starter-active-360x800-mobile-sm.png` .. `03c-starter-active-1440x900-desktop.png` (6 files) |
| **5. Suspended (`Starter Plan · Suspended` + Read-Only Banner)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `03d-suspended-readonly-360x800-mobile-sm.png` .. `03d-suspended-readonly-1440x900-desktop.png` (6 files) |
| **6. Expired (`Pro Plan · Expired` + Read-Only Banner & Export CTA)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `03e-expired-readonly-360x800-mobile-sm.png` .. `03e-expired-readonly-1440x900-desktop.png` (6 files) |
| **7. Active Paid Pro (`Pro Plan · Active`)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `03f-paid-pro-active-360x800-mobile-sm.png` .. `03f-paid-pro-active-1440x900-desktop.png` (6 files) |
| **8. Account Menu & Clinic/Branch Context Drawer (`PW-MOD01-06`)** | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | **`PASS`** (`0px` overflow) | `04-account-menu-360x800-mobile-sm.png` .. `04-account-menu-1440x900-desktop.png` (6 files) |
| **9. OIDC Fail-Closed Callback & Denial Banners + Post-Logout Redirect** | — | — | — | — | — | **`PASS`** (`0px` overflow) | `02-oidc-invalid-state-fail-closed.png`, `05-post-logout-redirect-to-login.png` |

---

### 4. Exact Test Commands, Exit Codes & Totals

1. **PHPUnit Command:**
   ```bash
   docker exec dentra-web php artisan test \
     tests/Feature/Module1AuthOnboardingSubscriptionTest.php \
     tests/Feature/Auth/AutomaticClinicOnboardingTest.php \
     tests/Feature/Auth/XoftwareSSOFlowTest.php \
     tests/Feature/AuthorizationAndEntitlementRepairTest.php \
     tests/Feature/FinancialIntegrityIncidentTest.php
   ```
   - **Exit Code:** `0`
   - **Totals:** **`36 passed, 0 failed, 0 skipped (419 assertions)`** in `100.13s`:
     - `Module1AuthOnboardingSubscriptionTest`: `6 passed`
     - `AutomaticClinicOnboardingTest`: `3 passed`
     - `XoftwareSSOFlowTest`: `15 passed`
     - `AuthorizationAndEntitlementRepairTest`: `4 passed`
     - `FinancialIntegrityIncidentTest`: `8 passed`
2. **Playwright Command:**
   ```bash
   docker run --rm --network host \
     -e PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 \
     -e PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
     -v /home/zendrick/projects/Clinic:/app -w /app \
     flexzone-chromium:test \
     npx playwright test tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts
   ```
   - **Exit Code:** `0`
   - **Totals:** **`4 passed, 0 failed, 0 skipped (46.9s)`**, **`0` console errors**, **`0` uncaught page errors**, **57 total evidence screenshots** saved in `docs/testing/evidence/module-01/`.

---

### 5. Final Module 1 Gate Status (`PASS` — Human Approved 2026-11-24)

All 3 review observations (`REV-MOD01-01`, `REV-MOD01-02`, `REV-MOD01-03`) were resolved and verified with PHPUnit and 6-viewport Playwright suites.
**Human Approval:** The user formally granted approval for Module 1 on 2026-11-24 (`TC-MOD01-01` through `TC-MOD01-05` marked `PASS`), and authorized **Phase 5 — Module 2 ONLY**.

---

## PART IV — PHASE 5 MODULE 2 EXECUTION (TENANT CONTEXT, BRANCH CONTEXT, RBAC, DENTIST VERIFICATION & ENTITLEMENTS)

| Test ID | Scope | Target Invariants | Status |
|---|---|---|---|
| **`TC-MOD02-01`** | Context Switching & Cross-Tenant Isolation | Multi-tenant and multi-branch isolation (`POST /app/context/switch-branch`, `POST /app/context/switch-tenant`); cross-tenant probing returns `403`/`404`. | `HUMAN APPROVED — LOCAL ACCEPTANCE` (All Tests Passed) |
| **`TC-MOD02-02`** | Dentist Verification Gate (`INV-LEG-11`) | In `team_based` mode, unverified doctor is blocked (`403`) from DCC chair calls, SOAP note saving, Odontogram edits, Treatment Ledger authoring, and Visit completion. Admin verification (`POST /app/foundation/dentists/{id}/verify`) immediately unlocks all clinical workflows; revocation relocks them. | `HUMAN APPROVED — LOCAL ACCEPTANCE` (All Tests Passed) |
| **`TC-MOD02-03`** | All-in-One Mode (`solo_practice`) | Owner/Admin clinician in `solo_practice` mode operates both administrative and clinical workflows without role errors while preserving tenant isolation and audit attribution. Reverting to `team_based` restores strict doctor credential requirement for admins. | `HUMAN APPROVED — LOCAL ACCEPTANCE` (All Tests Passed) |
| **`TC-MOD02-04`** | Subscription Plan Entitlements | Starter (`clinic-starter`) blocks Billing/Packages (`403 PLAN_UPGRADE_REQUIRED`); Expired Pro enters Read-Only Mode (outer HTTP middleware returns `403 SUBSCRIPTION_EXPIRED_READ_ONLY`, inner domain gates return `403 READ_ONLY_MODE`, while permitting reads and data exports); Active Pro has full operational access. | `HUMAN APPROVED — LOCAL ACCEPTANCE` (PHPUnit & Playwright Passed) |

---

### 1. Verification Details by Invariant Area

#### 1.1 Context Switching & Cross-Tenant Isolation (`TC-MOD02-01` & `PW-MOD02-01`)
- **Multi-Branch Switching:** Authenticated users switch branches via `POST /app/context/switch-branch`. Session receives `active_branch_id` and writes audit event `context.branch_switched`. Reloading the page confirms branch persistence. Cross-branch isolation prevents non-assigned staff from switching branches (`403 UNAUTHORIZED_BRANCH_SWITCH`), and blocks cross-tenant branch IDs (`403 BRANCH_NOT_AVAILABLE`).
- **Multi-Tenant Switching:** Multi-tenant users switch active clinic tenant via `POST /app/context/switch-tenant`. Session receives `active_tenant_id` and writes audit event `context.tenant_switched`. Unauthorized tenant switching is rejected with `403 UNAUTHORIZED_TENANT_SWITCH`.
- **Cross-Tenant Resource Isolation:** Querying Tenant B's patient (`GET /app/patients/{id}`) or clinical encounter (`GET /app/clinical/encounters/{id}`) while active in Tenant A returns `404 Not Found` (fail-closed TenantScope).
- **Playwright Proof:** `PW-MOD02-01` verified across all 6 viewports (`360x800` to `1440x900`), capturing screenshots with zero horizontal overflow.

#### 1.2 Role Boundaries & RBAC Navigation (`PW-MOD02-02`)
- **Doctor Role:** Clinical navigation displays Doctor Command Center (`[data-sidebar-id="dcc"]`), Calendar, Patient Records, and Follow-Up Center. Reception is hidden; Admin workforce/settings modules are hidden. Direct backend probe to `/app/admin/workforce` returns `403 UNAUTHORIZED_ADMIN`.
- **Staff Role:** Front-desk navigation displays Reception (`[data-sidebar-id="reception"]`), Calendar, Patient Records, and Billing Hub. Doctor Command Center is hidden; Admin consoles are hidden. Direct backend probe to `/app/dcc` returns `403 UNAUTHORIZED_DCC_ACCESS`, and to `/app/admin/workforce` returns `403 UNAUTHORIZED_ADMIN`.
- **Admin Role:** Administrative navigation displays Workforce Directory, Branches, Roles, Reports, Settings, Exports, as well as operational modules.
- **Playwright Proof:** `PW-MOD02-02` passed in 1.2m across all 6 viewports with screenshots for Doctor, Staff, and Admin roles.

#### 1.3 Dentist Verification Gate (`TC-MOD02-02` & `PW-MOD02-03`)
- **Unverified Doctor Gate:** In `team_based` mode, an unverified doctor profile (`verification_status = 'unverified'`) is strictly blocked from:
  - Doctor Command Center: `GET /app/dcc` returns `403` with `Errors/RestrictedAccess` (`UNAUTHORIZED_DCC_ACCESS`).
  - Chair Queue: `POST /app/queue/call-next` returns `403 UNVERIFIED_DENTIST`.
  - Clinical Notes: `POST /app/clinical/encounters/{visit}/notes` returns `403 DOCTOR_CREDENTIALS_REVOKED`.
  - Odontogram: `POST /app/clinical/encounters/{visit}/odontogram/conditions` returns `403 UNAUTHORIZED_ODONTOGRAM_WRITE`.
  - Treatment Ledger: `POST /app/clinical/encounters/{visit}/ledger` returns `403 UNAUTHORIZED_CLINICAL_ACCESS`.
  - Visit Completion: `POST /app/clinical/encounters/{visit}/complete` returns `403` ('Only a verified dentist can author, sign, or complete clinical encounters.').
  - Self-verification attempt: Doctor attempting to self-verify returns `403`.
- **Admin Verification (`POST /app/foundation/dentists/{id}/verify`):** Administrator verifies dentist credentials. DB updates `verification_status = 'verified'`, sets `verified_by_user_id`, and logs `dentist_credentials.verified` audit event.
- **Immediate Clinical Unlock:** Verified doctor immediately accesses `/app/dcc` (`200 OK`) and successfully authors clinical notes, odontogram conditions, and treatment ledger rows.
- **Admin Revocation (`POST /app/foundation/dentists/{id}/revoke`):** Administrator revokes standing. DB updates `verification_status = 'revoked'` and logs `dentist_credentials.revoked`. DCC (`403`) and Visit Completion (`403`) are immediately blocked again.
- **Playwright Proof:** `PW-MOD02-03` verified unverified block screen and verified unlocked DCC.

#### 1.4 All-in-One Mode (`solo_practice`) (`TC-MOD02-03` & `PW-MOD02-04`)
- **Solo Practice Mode:** Clinic owner/admin clinician operates with full administrative and clinical authority simultaneously.
- **Access & Full Workflow Granted:** Can access `/app/admin` (`200 OK`), `/app/staff/dashboard` (`200 OK`), `/app/dcc` (`200 OK`), start clinical encounters, author SOAP notes (`200 OK`), author treatment ledger rows (`200 OK`), and complete clinical encounters (`POST /app/clinical/encounters/{visit}/complete` -> `200 OK`), with `security_audit_events` logging `clinical_encounter.completed` correctly attributed to the solo owner clinician.
- **Team-Based Reversion Guard:** When the clinic is reverted to `team_based` mode, a non-doctor administrator is blocked from `/app/dcc` (`403 UNAUTHORIZED_DCC_ACCESS`).
- **Playwright Proof:** `PW-MOD02-04` passed in 41.6s across all 6 viewports with screenshots.

#### 1.5 Subscription Plan Entitlements (`TC-MOD02-04` & `PW-MOD02-05`)
- **Starter Plan (`clinic-starter`):** Nav hides billing hub; direct probe to `GET /app/billing` and `GET /app/billing/packages` returns `403 PLAN_UPGRADE_REQUIRED`.
- **Expired Pro Plan (`clinic-pro`, `status = 'expired'`):** Topbar/menu displays Read-Only Mode banner. Read routes (`/app/patients`, `/app/calendar`) and data exports succeed; operational writes (`POST /app/patients`, `POST /app/appointments`) are blocked with `403 SUBSCRIPTION_EXPIRED_READ_ONLY`. Whitelisted branch switching succeeds.
- **Active Pro Plan (`clinic-pro`, `status = 'active'`):** Full operational read/write access restored. `/app/billing` and `/app/billing/packages` return `200 OK`.
- **Playwright Proof:** `PW-MOD02-05` passed in 6.0s with screenshots.

---

### 2. Exact Test Commands, Exit Codes & Totals

1. **Module 2 PHPUnit Test Suite (Expanded for Visit Completion Gate, Solo Practice & `REM-MOD02-02/05`):**
   ```bash
   docker exec dentra-web php artisan test tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php
   ```
   - **Exit Code:** `0`
   - **Result:** **`7 passed, 0 failed, 0 skipped (85 assertions)`** in `43.02s`

2. **Combined Authorization & Module 2 PHPUnit Test Suite:**
   ```bash
   docker exec dentra-web php artisan test tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php tests/Feature/AuthorizationAndEntitlementRepairTest.php
   ```
   - **Exit Code:** `0`
   - **Result:** **`11 passed, 0 failed, 0 skipped (210 assertions)`** in `39.15s`

3. **Module 2 Playwright E2E Test Suite (Repeatable 2x Consecutive Runs Across All 6 Viewports):**
   ```bash
   docker run --rm --network host \
     -e PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 \
     -e PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
     -v /home/zendrick/projects/Clinic:/app -w /app \
     flexzone-chromium:test \
     npx playwright test tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts
   ```
   - **Run 1:** Exit Code `0`, **`6 passed, 0 failed, 0 skipped`** in `2.9m`
   - **Run 2 (Repeated Immediately):** Exit Code `0`, **`6 passed, 0 failed, 0 skipped`** in `3.4m`
   - **Evidence Screenshots:** **41 screenshot files** saved in `docs/testing/evidence/module-02/` across all 6 viewports (`360x800`..`1440x900`, including `06-workforce-5tabs-*.png`). Zero unexpected console/page errors.

4. **Workforce & Admin Vitest Component Suite (`REM-MOD02-06`):**
   ```bash
   docker run --rm -v /home/zendrick/projects/Clinic:/app -w /app flexzone-chromium:test \
     npx vitest run resources/js/__tests__/DentistVerificationRemediation.test.tsx resources/js/__tests__/UnifiedWorkforceManagement.test.tsx resources/js/__tests__/ClinicAdminConsolidation.test.tsx
   ```
   - **Exit Code:** `0`
   - **Result:** **`3 test files, 23 passed (0 failed, 0 skipped)`** in `5.47s` (covering `DentistCredentialsModal`, `Workforce`, `WorkforceStaffCard`, and `Doctors`).

5. **Workforce PHPUnit Regression Suite:**
   ```bash
   docker exec dentra-web php artisan test tests/Feature/Workforce/ClinicWorkforceManagementTest.php
   ```
   - **Exit Code:** `0`
   - **Result:** **`12 passed, 0 failed, 0 skipped (121 assertions)`** in `33.24s`

6. **Financial Forensic Record Baseline Integrity Verification (Both Suites):**
   - **Suite A: Financial Incident Integrity Test:**
     ```bash
     docker exec dentra-web php artisan test tests/Feature/FinancialIntegrityIncidentTest.php
     ```
     - **Exit Code:** `0`
     - **Result:** **`8 passed, 0 failed, 0 skipped (86 assertions)`** in `33.94s`
   - **Suite B: POS Financial Integrity & Concurrency Test:**
     ```bash
     docker exec dentra-web php artisan test tests/Feature/PosFinancialIntegrityTest.php
     ```
     - **Exit Code:** `0`
     - **Result:** **`6 passed, 0 failed, 0 skipped (18 assertions)`** in `0.64s`
   - **Reconciled Financial Total:** **`14 passed, 0 failed, 0 skipped (104 assertions)`** across both suites.
   - **All 7 preserved forensic records** (`invoices.id = 5` / `INV-20261124-0001`, `invoice_items.id = 3`, `payment_transactions.id = 3` / `PAY-20261124-0001`, `package_payments.id = 3`, `patient_packages.id = 1`, `patient_visits.id = 25`, `security_audit_events.id = 4451`) verified 100% intact in MySQL (`clinic_v2_testing`) with unmodified baseline timestamps (`2026-11-24 07:29:18` / `07:29:19`).

7. **Production Vite Build & Global TypeScript Check (`flexzone-chromium:test`):**
   - **Vite Build (`npm run build`):** Exit Code `0` (`✓ 3588 modules transformed`, built in `14.81s`).
   - **Global TypeScript (`npx tsc --noEmit`):** **Exit Code `2` (Global Check Failed)** solely due to **2 pre-existing errors** in untouched [`resources/js/Pages/Billing/InvoiceShow.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/InvoiceShow.tsx#L123-L124) (`Property 'total_amount' / 'amount_paid' does not exist on type 'InvoiceData'`, introduced on staging commit `32cb574`). **0 TypeScript errors** exist in any Module 2 / Module 2.1 / Workforce / Doctors files.

8. **Independent Acceptance Verification Rerun:** Re-executed independently with identical pass counts (`Module 2 PHPUnit` `7/7` in `39.93s`; `Combined Auth` `11/11` in `36.53s`; `Workforce` `12/12` in `36.15s`; `Financial` `8/8` in `34.24s` + `6/6` in `0.82s`; `Vitest` `23/23` in `8.51s`; `Vite build` `14.81s`; `Playwright` 2x consecutive `6/6` in `3.4m` and `3.5m`); full details in [`DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md).

---

### 3. Error Contract & UI Change Reconciliation

1. **Expired Subscription Error Contract Reconciliation:**
   - **Outer HTTP Route Middleware (`EnforceOperationalAccess.php`):** Intercepts all non-GET/HEAD/OPTIONS requests under `/app/*` and returns JSON with `"error": "SUBSCRIPTION_EXPIRED_READ_ONLY"` (`HTTP 403`).
   - **Inner Domain Controllers & Clinical Gates (`ClinicalPlanGate.php`, `BillingInvoiceController.php`, etc.):** Throws `AccessDeniedHttpException` or aborts with message prefix `"READ_ONLY_MODE: ..."` (`HTTP 403`).
   - **Reconciliation Determination:** Both terms are authoritative at their respective architectural layers. `SUBSCRIPTION_EXPIRED_READ_ONLY` is the wire JSON error code returned to API clients; `READ_ONLY_MODE` is the high-level business operational state and domain exception label.

2. **UI Change Inventory & Module 2.1 Remediation Status (`REM-MOD02-01..06`):**
   - **Changed UI Files (4 files):** `DentistCredentialsModal.tsx`, `Doctors.tsx`, `Workforce.tsx`, `WorkforceStaffCard.tsx` (plus `DentistVerificationRemediation.test.tsx`). See full details in [`DENTRA_MODULE2_1_REMEDIATION_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_1_REMEDIATION_REPORT.md).
   - **Approval & Deployment Status:** Local remediation implemented and verified across Vitest (`23/23`), Vite build (`14.81s`), and 2x Playwright (`6/6` twice); global `npx tsc --noEmit` exits `2` due solely to pre-existing `InvoiceShow.tsx:123-124`. **NOT committed, NOT pushed, and NOT deployed to staging**.

---

### 4. Operational Staging & Acceptance Status

- **Local Automated Acceptance:** **PASSED** (`7/7` Module 2 PHPUnit [85 assertions]; `11/11` combined auth [210 assertions]; `12/12` workforce [121 assertions]; `14/14` financial [104 assertions]; `23/23` Vitest; Vite build `14.81s`; `6/6` Playwright twice consecutively across 6 viewports with `41` screenshots; note global `npx tsc --noEmit` exits `2` due solely to 2 unresolved pre-existing errors in untouched `InvoiceShow.tsx:123-124`).
- **Module 2 Human Local Acceptance:** **`HUMAN APPROVED — LOCAL ACCEPTANCE`** — Explicitly approved by Project Owner on `2026-11-24` based on [`DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md).
- **Staging Deployment:** **NOT AUTHORIZED** (Staging Dokploy image remains at commit `91cca38`; readiness & UAT preparation documented in [`DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md)).
- **Actual Staging Role-Based Workflow Execution:** **PENDING** (Awaiting separate deployment authorization for `clinicstaging.xoftwarex.com`).
- **Clinic Owner UAT:** **PENDING** (Initial Owner feedback addressed locally; post-deployment staging UAT checklist prepared and pending).
- **Sequential Gate Enforced:** **`MODULE 2: HUMAN APPROVED — LOCAL ACCEPTANCE`** | **`STAGING DEPLOYMENT: NOT AUTHORIZED`** | **`MODULE 3: LOCKED / NOT AUTHORIZED`**.
