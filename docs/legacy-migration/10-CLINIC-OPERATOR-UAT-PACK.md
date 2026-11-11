# 10 — Clinic Operator UAT Pack & Exception Acceptance Checklist

**System Under Test:** DENTRA V2 Clinical Platform (WS1 Release Candidate)  
**Integrated Candidate Branch:** `integrate/ws1-012-final-acceptance` (rebased onto primary `staging` baseline `1777bdf`, including cherry-picked WS1 fixes `17f9cdd` plus Phase 2–6 integration & regression hardening)  
**Primary Staging URL (Pre-Integration Baseline `1777bdf` Only):** `https://clinicstaging.xoftwarex.com` *(Awaiting approved release deploy of `integrate/ws1-012-final-acceptance`; does NOT yet run `c623f2e`/Phase 4 fixes)*  
**Local Docker Integrated Candidate URL (Verified Revision Under Test):** `http://127.0.0.1:8000`  
**Human UAT Acceptance Status:** **`PENDING` (Technical Acceptance Complete; Human Clinical, Accounting & Owner Sign-Off Required)**  
**Document Purpose:** Guide non-technical clinic owners, administrators, receptionists, doctors, and billing personnel through live browser User Acceptance Testing (UAT) using **strictly synthetic QA clinics and patients**, plus formal Clinical & Accounting review of historical legacy data exceptions prior to any staging/production cutover.

> [!CAUTION]
> **Operator Safety & Privacy Rules (Mandatory):**
> 1. **Never enter real patient names, real birthdates, real phone numbers, real clinical notes, or live BIR tax claims** during UAT. Use only the synthetic clinic accounts and synthetic chart numbers listed below.
> 2. **Never write passwords into screenshots, UAT sheets, chat messages, or Obsidian notes.** Retrieve test account credentials exclusively from the authorized team password vault or sign in using **Continue with Xoftware X** / **Sign in with Xoftware X** on staging.
> 3. **Do not pre-mark checkboxes.** Human reviewers must personally execute each step, attach redacted screenshot/log references, and complete sign-off fields only after verifying persisted state across page reloads.

---

## 1. Synthetic Clinic Test Environments & Accounts

All UAT accounts correspond to the three synthetic clinics provisioned via `php artisan dentra:seed-three-clinics --apply` (staging / non-production QA) or `DevHarnessSeeder` (local Docker QA):

| QA Clinic Environment | Subscription State & Plan | Authorized QA Email Identities *(Retrieve Password Out-of-Band from Vault)* | Synthetic Patient Cohort |
| :--- | :--- | :--- | :--- |
| **QA Clinic A (`dentra-qa-clinic-a`)**<br>*Branch: DENTRA QA Clinic A - Makati Flagship* | **ACTIVE — Clinic Pro** (`appointments`, `clinic_billing`, `emr`, `patients`) | - Owner: `qa.owner.clinica@qa.staging.xoftwarex.com`<br>- Clinic Admin: `qa.admin.clinica@qa.staging.xoftwarex.com`<br>- Doctor: `qa.doctor.clinica@qa.staging.xoftwarex.com` *(PRC-0018961)*<br>- Reception / Billing Staff: `qa.staff.clinica@qa.staging.xoftwarex.com` | `QA-A-0001` .. `QA-A-0025` *(Juan Carlos Dela Cruz, Maria Theresa Santos, etc.)*; pre-seeded invoices `INV-QA-A-0001..0002`, active packages |
| **QA Clinic B (`dentra-qa-clinic-b`)**<br>*Branch: DENTRA QA Clinic B - BGC Center* | **EXPIRED — Pro (`Read-Only Mode`)** | - Owner: `qa.owner.clinicb@qa.staging.xoftwarex.com`<br>- Admin: `qa.admin.clinicb@qa.staging.xoftwarex.com`<br>- Doctor: `qa.doctor.clinicb@qa.staging.xoftwarex.com`<br>- Staff: `qa.staff.clinicb@qa.staging.xoftwarex.com` | `QA-B-0001` .. `QA-B-0025`; historical Sept–Oct completed visits, locked SOAP notes, tooth records, `INV-QA-B-0001..0004`, pre-booked appointments |
| **QA Clinic C (`dentra-qa-clinic-c`)**<br>*Branch: DENTRA QA Clinic C - Cebu Express* | **ACTIVE — Starter (`clinic-starter`)** | - Owner: `qa.owner.clinicc@qa.staging.xoftwarex.com`<br>- Admin: `qa.admin.clinicc@qa.staging.xoftwarex.com`<br>- Doctor: `qa.doctor.clinicc@qa.staging.xoftwarex.com`<br>- Staff: `qa.staff.clinicc@qa.staging.xoftwarex.com` | `QA-C-0001` .. `QA-C-0025`; appointments & basic patient directory only (no billing/EMR/queue entitlements) |
| **Local Docker Sandbox (`http://127.0.0.1:8000`)** | Local Integrated Candidate Verification & Pre-Deploy Rehearsal | Seeded `dentra-qa-clinic-a/b/c` (`php artisan dentra:seed-three-clinics --apply`) plus `/dev/session-login` harness for local-only QA | Synthetic `QA-A-*`, `QA-B-*`, `QA-C-*`, plus `ws1_012_*` isolated synthetic QA records |

**Login Instructions:** Navigate to `/login`, verify the card displays **Workforce Email** + **Continue with Xoftware X**, **Sign in with Google**, and **Sign in with Xoftware X** without leaking tenant data, then complete Central SSO login (or local test harness on `127.0.0.1:8000` only).

### 1.1 Live Staging Automated Browser & Database Pre-Verification Summary (`2026-11-11`)

On `2026-11-11T10:55+08:00`, all 7 role-based and entitlement scenarios were executed live against `https://clinicstaging.xoftwarex.com` via Central OAuth2/PKCE + TOTP 2FA (`tests/e2e/master_clinic_uat_suite.mjs`) and independently cross-checked against the live `dentra_staging_mysql` database (`7/7` scenarios passed, exit code `0`). All human acceptance checkboxes below remain **unmarked** for human operator sign-off.

| Scenario | QA Account & Tenant Scope | Live Browser HTTP & UI Outcome | Live Staging MySQL Verification | Captured Redacted Screenshots |
| :--- | :--- | :--- | :--- | :--- |
| **1. Clinic Owner** | `qa.owner.clinica@qa.staging.xoftwarex.com` (`tenant_id=3`, `DENTRA QA Clinic A`, Active Pro) | `/app/foundation` (`200`), `/app/billing/packages` (`200`), `/app/billing` (`200`), `/app/audit-logs` (`200`); reload verified | `clinic_packages` queried (`tenant_id=3`); `TenantSubscription` active `clinic-pro` | `uat_01_owner_foundation.png`, `uat_01_owner_packages_catalog.png` |
| **2. Clinic Admin** | `qa.admin.clinica@qa.staging.xoftwarex.com` (`tenant_id=3`, `DENTRA QA Clinic A`, Active Pro) | `/app/foundation` (`200`), `POST /app/foundation/dentists/17/verify` (`200`), `/app/patients` (`200`), `/app/calendar` (`200`) | `dentist_profiles` (`user_id=17`) verified (`verification_status='verified'`, `verified_by_user_id=16`); `patients=27` | `uat_02_admin_patients_directory.png`, `uat_02_admin_calendar_oversight.png` |
| **3. Receptionist** | `qa.staff.clinica@qa.staging.xoftwarex.com` (`tenant_id=3`, `DENTRA QA Clinic A`, Active Pro) | `/app/staff/dashboard` (`200`), `/app/patients` (`200`), `/app/follow-ups` (`200`), Public TV `/display/dentra-qa-clinic-a/dentra-qa-clinic-a-main` (`200`), `/app/dcc` (`403` role guard) | Public display `/state` JSON (`200`) verified `ZeroPHI=true`; `patient_visits=3` | `uat_03_receptionist_patients.png`, `uat_03_receptionist_queue_dashboard.png`, `uat_03b_public_tv_display.png`, `uat_03c_receptionist_followups.png` |
| **4. Doctor** | `qa.doctor.clinica@qa.staging.xoftwarex.com` (`tenant_id=3`, `DENTRA QA Clinic A`, Active Pro, `PRC-0018961`) | `/app/dcc` (`200`), `/app/clinical/encounters/16` (`200`), `/app/follow-ups` (`200` doctor-scoped) | `patient_tooth_records=3` (`tenant_id=3`); encounter `#16` locked historical integrity preserved | `uat_04_doctor_dcc.png`, `uat_04b_doctor_followup.png`, `uat_04c_doctor_encounter_workspace.png` |
| **5. Billing Personnel** | `qa.staff.clinica@qa.staging.xoftwarex.com` (`tenant_id=3`, `DENTRA QA Clinic A`, Active Pro) | `/app/billing` (`200`), `/app/billing/invoices/17` (`200`), `POST /app/billing/invoices/17/void` (`403` non-admin guard) | `invoices=2` (`INV-QA-A-0001` Paid `₱2,500.00`, `INV-QA-A-0002` Partial `₱4,000.00 / ₱8,500.00`), `payment_transactions=2` | `uat_05_billing_invoices_hub.png`, `uat_05b_billing_invoice_detail.png` |
| **6. Expired Clinic B** | `qa.owner.clinicb@qa.staging.xoftwarex.com` (`tenant_id=4`, `DENTRA QA Clinic B`, Expired Pro) | `/app/foundation` (`200`), `/app/patients` (`200`), `/app/billing` (`200`), `POST /app/patients` (`403`), cross-tenant `/app/clinical/encounters/16` (`404`) | `patients` count unchanged (`25 -> 25`, zero rows mutated) | `uat_06_clinicb_expired_foundation.png`, `uat_06b_clinicb_historical_patients.png` |
| **7. Starter Clinic C** | `qa.owner.clinicc@qa.staging.xoftwarex.com` (`tenant_id=5`, `DENTRA QA Clinic C`, Active `clinic-starter`) | `/app/foundation` (`200`), `/app/patients` (`200`), `/app/calendar` (`200`); Pro-gated `/app/dcc` (`403`), `/app/billing` (`403`), `/app/billing/packages` (`403`) | `tenant_subscriptions.plan_code = 'clinic-starter'` (`tenant_id=5`) | `uat_07_clinicc_starter_foundation.png`, `uat_07b_clinicc_dcc_gated.png`, `uat_07c_clinicc_billing_gated.png` |

**Defects Discovered & Remediated on Branch `feat/ws1-012-clinic-operator-uat`:**
- **`DEF-WS1-012-01` (P1 — Seeded QA Doctor Unverified Standing Blocking `/app/dcc` & Encounters with HTTP 403):** `SeedThreeClinicStagingCommand` passed `verification_status` to `DentistProfile::updateOrCreate()`, which excludes credentialing fields from `$fillable`. Remediated by invoking `$profile->verify($users['owner'])` in `SeedThreeClinicStagingCommand.php` and verified live on staging via Admin endpoint `POST /app/foundation/dentists/17/verify`.
- **`DEF-WS1-012-02` (P2 — E2E OAuth Consent Selector Collision & Route Mismatches):** `button:has-text("Allow")` matched the cookie banner's `Allow all` button on `staging.xoftwarex.com/oauth/authorize` instead of the OAuth `Authorize` submit button. Remediated in `tests/e2e/three_clinic_staging_acceptance.spec.ts` and `tests/e2e/master_clinic_uat_suite.mjs`.
- **`DEF-WS1-012-03` (P2 — Public Waiting Room TV Display Missing-Glyph Tofu Boxes):** Raw Unicode emojis (`🔔`, `⛶`, `👨‍⚕️`, `🛋️`) rendered as missing-glyph boxes in headless/Linux fonts on `/display/{tenant}/{branch}`. Replaced with Bootstrap Icons (`bi-bell-fill`, `bi-arrows-fullscreen`, `bi-heart-pulse`, `bi-check2-circle`) in `resources/js/Pages/Queue/PublicDisplay.tsx`. *(Verified on Integrated Candidate Chromium `ws1-012-public-display-kiosk.png` + `PublicDisplay.test.tsx`; awaiting staging deploy.)*
- **`DEF-WS1-012-04` (P2 — Duplicate `"Dr. Dr."` Prefix When Doctor `first_name` Contains `"Dr."`):** Normalized initially in `StaffDashboardController.php`, `AppointmentCalendarController.php`, and `DoctorCommandCenterController.php` (`c623f2e`), and consolidated on `integrate/ws1-012-final-acceptance` via canonical `User::formatDoctorName()` across `16` PHP callers + `User.php` (`17` PHP files) and `2` TSX views (`AppointmentEvent.tsx`, `Staff/Dashboard.tsx`). *(Verified in `UserFormatDoctorNameTest.php`, `DoctorHonorificDeduplicationTest.php`, and Integrated Candidate Chromium E2E; awaiting staging deploy.)*

### 1.2 Integrated Candidate Transactional Acceptance & Regression Evidence (`2026-11-11`, Branch `integrate/ws1-012-final-acceptance`)

#### Environment Verification Boundary (Deployed Staging vs. Integrated Candidate)

| Verification Area | Deployed Staging (`https://clinicstaging.xoftwarex.com`, pre-cherry-pick) | Local Integrated Candidate (`integrate/ws1-012-final-acceptance` on `http://127.0.0.1:8000`) |
| :--- | :--- | :--- |
| **Unified Super Admin SSO (`41555d1` -> `1777bdf`) & Pairing** | Present | Preserved cleanly + `EnsurePlatformOperator` fail-closed SSO bypass fixed (`test_21` added) |
| **WS1-012 Fixes (`c623f2e`, `DEF-WS1-012-01..04`)** | `DEF-WS1-012-01` & `02` exercised manually/live earlier; `PublicDisplay` icon fix & `User::formatDoctorName` **NOT yet deployed** | **100% verified** in Playwright Chromium + PHPUnit (`UserFormatDoctorNameTest`, `DoctorHonorificDeduplicationTest`, `ThreeClinicAuthoritativeIntegrationTest`) + Vitest (`PublicDisplay.test.tsx`) |
| **Phase 4 Bugfixes (`DEF-WS1-012-05..08`)** | **NOT yet deployed** | **100% fixed & verified** via real browser persistence journeys + `Phase4IntegrationRegressionsTest` + `InvoiceShow.test.tsx` |

#### Phase 4 Full Transactional Persistence Journeys (`tests/e2e/ws1_012_transactional_acceptance_local.spec.ts` — `1 passed (2.1m)`, Exit Code `0`)

Every journey below executed **Browser UI input -> Authorized HTTP request -> Verified MySQL database change -> Full browser reload (`F5`) -> Audit trail verification** against seeded synthetic QA clinics on `http://127.0.0.1:8000` serving the exact Vite build (`manifest.json` SHA-256 `5897c8465b9474357d98357e8e7ab9c1f2208b5ed37dddf2e589342737c6bd02`):

| Workflow Domain | Verified End-to-End Lifecycle Actions | Database & Audit Verification | Captured Evidence (Artifacts Directory) |
| :--- | :--- | :--- | :--- |
| **1. Reception & Kiosk Display** | Created synthetic patient -> created open-time appointment (`purpose='WS1-012 Transactional E2E Root Check'`) -> checked in (`QueueTicket`) -> handed off/reassigned queue ticket to substitute doctor -> reloaded `/app/staff/dashboard` -> opened unauthenticated `/display/dentra-qa-clinic-a/dentra-qa-clinic-a-main` | `patients`, `appointments`, `queue_tickets`, `queue_assignment_logs`, `appointment_status_histories` persisted; Zero-PHI kiosk shows Bootstrap Icons + `Dr. Elena Santos` / `Dr. Mateo Cruz` (`0` duplicate `"Dr."`, `0` tofu boxes) | `ws1-012-reception-queue.png`, `ws1-012-public-display-kiosk.png` |
| **2. Doctor Encounter & Follow-Up** | Handoff doctor called patient from DCC -> opened encounter workspace -> added tooth `#26` `Composite Filling` (`₱3,000.00`, `Tdy=true`) -> saved SOAP -> recorded Odontogram condition (`filled`) -> completed visit (`CompleteVisitModal`) with follow-up recall -> opened `/app/follow-ups` & scheduled follow-up | `patient_visits.status='completed'`, `clinical_notes.is_locked=1`, `patient_tooth_records`, `visit_treatment_ledgers`, `clinical_follow_ups`, `clinical_followup_logs` persisted & visible on reload | `ws1-012-doctor-workspace.png` |
| **3. Billing & Partial/Full Settlement** | Loaded generated invoice (`₱3,000.00`) -> paid `₱1,200.00` Cash -> reloaded (`PARTIALLY PAID` amber badge, `₱1,800.00` balance) -> paid remaining `₱1,800.00` GCash -> reloaded (`PAID` green badge, `₱0.00` balance, 2 tx) | `payment_transactions` (`2` rows summing `₱3,000.00`), `invoices.payment_status='paid'`, `balance_due=0.00`, immutable payment timeline preserved | `ws1-012-billing-partial.png`, `ws1-012-billing-paid.png` |
| **4. Clinic Admin & Audit Trail** | Verified unverified doctor via domain credential endpoint (`/app/foundation/dentists/{id}/verify`) -> saved non-doctor team member preset (`team_based`) -> opened `/app/audit-logs` & filtered Billing module -> inspected `/app/calendar` oversight | `dentist_profiles.verification_status='verified'`, `branch_memberships` updated, `/app/audit-logs` renders all 4 audit log tables with `Dr.` normalized cleanly | `ws1-012-admin-workforce-audit.png` |
| **5. Entitlements & Tenant Isolation** | Clinic B (Expired Pro) verified read-only UI + `POST /app/patients` blocked (`403`) + cross-tenant patient blocked (`404`); Clinic C (`clinic-starter`) verified `/app/dcc`, `/app/billing`, `/app/billing/packages` hidden & `403 PLAN_UPGRADE_REQUIRED` | Zero database rows mutated on Clinic B/C write attempts | `ws1-012-expired-clinicb-readonly.png`, `ws1-012-starter-clinicc-gated.png` |
| **6. Platform Operator Zero-PHI** | `platform_operator` logged into `/app/platform/integrations/xoftware`; blocked `403` from `/app/patients`, `/app/billing`, `/app/clinical/encounters/{id}` | Clinical Zero-PHI boundary intact | `ws1-012-platform-operator-pairing.png` |

#### Additional Defects Discovered & Remediated During Phase 4 (`DEF-WS1-012-05..08`)

- **`DEF-WS1-012-05` (Follow-Up Center Substitute Doctor Patient Visibility):** `FollowUpCenterController` doctor-scoped dropdown omitted patients treated via `QueueTicket` handoff or `PatientVisit` (`treating_doctor_id`/`doctor_id`). Remediated in `app/Http/Controllers/Web/FollowUpCenterController.php` and covered by `Phase4IntegrationRegressionsTest` & `Slice6FollowUpCenterParityTest`.
- **`DEF-WS1-012-06` (Billing Partial Payment Badge Mismatch):** `resources/js/Pages/Billing/InvoiceShow.tsx` checked `payment_status === 'partially_paid'` while backend sets `'partial'`, displaying a red `Unpaid` badge after partial payment. Fixed to support `'partial'` & `'partially_paid'`, sync `amount` input state, and verified in `InvoiceShow.test.tsx` (`3 passed`) and live Chromium screenshots.
- **`DEF-WS1-012-07` (`updateMember()` Rejecting `'team_based'` Preset with HTTP 422):** `FrontendFoundationController::updateMember()` validation omitted `'team_based'` on `operational_preset` & `branch_capabilities.*.operational_preset`. Fixed in `app/Http/Controllers/Web/FrontendFoundationController.php` and verified via `Phase4IntegrationRegressionsTest` & `FlexibleOperationsModeAndAllInOneDoctorTest`.
- **`DEF-WS1-012-08` (Audit Logs `/app/audit-logs` HTTP 500 `RelationNotFoundException`):** `AuditTrailController::index()` referenced nonexistent relation `changedBy` and mismatched columns across `AppointmentStatusHistory`, `QueueAssignmentLog`, `LedgerEditLog`, and `ClinicalFollowupLog`. Fixed all 4 queries + doctor name formatting in `app/Http/Controllers/Web/AuditTrailController.php` and verified via `Phase4IntegrationRegressionsTest` and live Chromium E2E.

#### Phase 6 Integrated Candidate Verification Matrix (`2026-11-11`, Branch `integrate/ws1-012-final-acceptance`)

| Check Suite | Exact Result | Duration | Exit Code |
| :--- | :--- | :--- | :--- |
| **Full PHPUnit Suite** (`docker exec dentra-web php artisan test`) | **`694 passed` (`4,189 assertions`, `0` skipped, `0` failed)** | `190.42s` | `0` |
| **Platform, SSO, Pairing & Webhook Security Subset** (`Platform/`, `XoftwareSSOFlowTest`, `Webhook/`, `WebhookSecurityTest`) | **`65 passed` (`291 assertions`)** *(includes `UnifiedSuperAdminSsoTest` `21/21`)* | `4.79s` | `0` |
| **Clinical Tenant/Branch/Role Isolation, 3-Clinic & Phase 4 Subset** (`TenantIsolationTest`, `BranchIsolationTest`, `AuthorizationPolicyTest`, `ThreeClinicAuthoritativeIntegrationTest`, `Phase4IntegrationRegressionsTest`, `DoctorHonorificDeduplicationTest`, `UserFormatDoctorNameTest`) | **`20 passed` (`143 assertions`)** *(full Workforce, Clinical, Billing & Follow-up suites also passed inside the `694/694` run)* | `20.96s` | `0` |
| **TypeScript Typecheck** (`./node_modules/.bin/tsc --noEmit`) | **Clean (`0` errors)** | — | `0` |
| **Vitest Frontend Unit Suite** (`./node_modules/.bin/vitest run`) | **`8 passed (8)` files, `52 passed (52)` tests** | `9.59s` | `0` |
| **Vite Production Build & Asset Parity** (`./node_modules/.bin/vite build`) | Built cleanly (`872` modules); served `http://127.0.0.1:8000/build/manifest.json` matches byte-for-byte (`sha256: 5897c846...`) | `5.50s` | `0` |
| **Playwright Chromium Local E2E (`ws1_012_transactional_acceptance_local.spec.ts`)** | **`1 passed` (`--workers=1 --retries=0`, `6/6` workflows + `9` screenshots)** | `2.1m` | `0` |

#### Remaining Manual Human UAT Workflows (Not Automated / Must Be Executed Manually)

1. Live staging OAuth2/PKCE + TOTP 2FA walkthrough on `https://clinicstaging.xoftwarex.com` **after** approved staging deployment of `integrate/ws1-012-final-acceptance`.
2. Physical browser `Print Receipt` / `Print Ticket Slip` thermal formatting check & real SMTP email delivery inspection (`UAT-REC-03`, `UAT-BIL-01`).
3. Mobile viewport `390x844` manual touch/ergonomics & `Escape` modal stacking check (`UAT-DOC-04`).
4. Full clinic package enrollment -> installment -> admin void & balance restoration cycle (`UAT-OWN-01`, `UAT-OWN-02`, `UAT-BIL-02`).
5. Rehearsed legacy historical continuity check (`UAT-MIG-01`) + Section 4 Clinical & Accounting disposition sign-offs (`EX-01..13`).

---

## 2. Role-Specific UAT Test Scripts

### Role 1: Organization Owner (`qa.owner.clinica@qa.staging.xoftwarex.com`)

#### UAT-OWN-01 — Clinic Packages Catalog Creation & Contractual Price Lock (`applied_cannot_edit`)
- **Test ID:** `UAT-OWN-01`
- **Prerequisites:** Staging URL accessible (or local Docker sandbox running with seeded packages & an enrolled synthetic patient); signed out of prior sessions.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A` (`dentra-qa-clinic-a`, Active Pro), actor `qa.owner.clinica@qa.staging.xoftwarex.com`, synthetic patient `QA-A-0009` (`Gabriel Luis Mendoza`).
- **Exact click-by-click steps:**
  1. Sign in as `qa.owner.clinica@qa.staging.xoftwarex.com` and verify landing on `/app/foundation`.
  2. In the left sidebar under **Patients**, click **Clinic Packages** (`/app/billing/packages`).
  3. Confirm the table shows the **Created Date & Creator** column for existing seeded packages (`Comprehensive Orthodontic Metal Braces (Upper & Lower)`, `Porcelain Veneers Smile Makeover (6 Anterior Units)`).
  4. Click **Create Package** in the top header.
  5. Enter Package Name: `UAT Ceramic Aligners Teen Pack`, Payment Structure: `Installment`, Discount: `10`, Contract Amount: `50000`, then click **Save Package**.
  6. Refresh the browser (`F5`) and verify the new row displays creator name, today's date, `Installment`, `₱50,000.00`, `10% OFF`, `ACTIVE`.
  7. Click **Edit** on a package that has **0 active enrollees** (`UAT Ceramic Aligners Teen Pack`), verify Contract Amount is editable, then click **Cancel** (or press `Esc`).
  8. Navigate to **Patient Records** (`/app/patients`), click **Open Record** on `QA-A-0009`, switch to the **Package** tab, click **Avail Package Now**, select `UAT Ceramic Aligners Teen Pack`, and click **Enroll Patient**.
  9. Return to **Clinic Packages** (`/app/billing/packages`) and click **Edit** on `UAT Ceramic Aligners Teen Pack` (now showing `1` active enrollee).
  10. Attempt to edit Contract Amount / Payment Structure (verify lock notice) and click **Archive** -> **Yes, Archive Package** on a disposable test package without blocking existing enrollments.
- **Expected UI response:** Create modal saves cleanly with visible toast/row update; `Created Date & Creator` renders properly; once `active enrollees >= 1`, the Edit modal displays the **contractual edit lock** (`applied_cannot_edit`) disabling `Contract Amount` and `Payment Structure` edits while allowing name edits.
- **Expected stored state:** `clinic_packages` stores `created_by_user_id`, exact decimal `50000.00`, `discount_percent = 10.00`; `patient_packages` stores snapshotted `total_payable = 45000.00`, `remaining_balance = 45000.00`, `status = ACTIVE`. Refresh preserves all values.
- **Relevant restrictions:** Duplicate package name (case-insensitive) within the same clinic must be rejected with a validation message; Starter Clinic C cannot access `/app/billing/packages`; Expired Clinic B hides **Create Package** and displays `Historical Read-Only View`.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-OWN-02 — Admin-Only Invoice Voiding, Mandatory Reason & Package Balance Restoration
- **Test ID:** `UAT-OWN-02`
- **Prerequisites:** Patient `QA-A-0009` enrolled in `UAT Ceramic Aligners Teen Pack` (`total_payable = ₱45,000.00`) and one package installment payment (`₱15,000.00`) already recorded (from `UAT-BIL-02` or pre-seeded).
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.owner.clinica@qa.staging.xoftwarex.com`, synthetic patient `QA-A-0009`, package invoice `INV-*` (`Source: Package`, `₱15,000.00`).
- **Exact click-by-click steps:**
  1. From the sidebar under **Financial**, click **Billing** (`/app/billing`).
  2. Click the **Package** button under **Source:** (`All Sources` / `Clinical` / `Package`).
  3. Locate the `₱15,000.00` package invoice for `QA-A-0009` and verify its badge reads **Package** (not Clinical).
  4. Click **Void Invoice** on that row.
  5. Leave the mandatory void reason blank and verify submission is blocked; then type `UAT duplicate test payment reversal` and click **Confirm Void / Refund**.
  6. Reload `/app/billing` (`F5`) and inspect **Void / Refunded** filter tab.
  7. Navigate to **Patient Records** (`/app/patients`), open `QA-A-0009` -> **Package** tab, and check **Remaining Balance** and **Package Payment History**.
  8. Open **Audit & Activity Logs** (`/app/audit-logs`) from the sidebar under **Administration**.
- **Expected UI response:** Blank void reason fails validation; valid void updates invoice status to `Void` immediately; patient's **Package** tab restores `Remaining Balance` from `₱30,000.00` back to `₱45,000.00` (and status back to `ACTIVE` if previously `COMPLETED`), and marks the payment row `voided`.
- **Expected stored state:** `invoices.invoice_status = 'void'`, `package_payments.status = 'voided'`, `patient_packages.amount_paid = 0.00`, `remaining_balance = 45000.00`, and an immutable `billing.invoice.void` / refund event in `security_audit_events` with reason `UAT duplicate test payment reversal`.
- **Relevant restrictions:** Receptionist (`staff`) and `doctor` roles must NOT see or be allowed to execute **Void Invoice** (`403` if forced); expired Clinic B blocks all void actions (`403 READ_ONLY_MODE`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### Role 2: Clinic Admin (`qa.admin.clinica@qa.staging.xoftwarex.com`)

#### UAT-ADM-01 — Workforce Management, Doctor Verification & Multi-Branch Context Check
- **Test ID:** `UAT-ADM-01`
- **Prerequisites:** Active Pro clinic (`dentra-qa-clinic-a`) with verified doctor `Dr. Jose Rizal A` and Receptionist `Diego Silang Staff A`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.admin.clinica@qa.staging.xoftwarex.com`.
- **Exact click-by-click steps:**
  1. Sign in as `qa.admin.clinica@qa.staging.xoftwarex.com` to land on `/app/foundation`.
  2. Review **Team & Branches** section: inspect branch details, doctor license (`PRC-0018961`), weekly schedule (`09:00–22:00`), and seat governance summary.
  3. Inspect staff capability overrides for `Diego Silang Staff A` (confirm billing/reception capabilities without granting clinical finding modification rights).
  4. Use the top-right branch/clinic switcher (if multiple branches/tenants assigned) and verify context updates cleanly without logging out.
  5. Click **Audit & Activity Logs** (`/app/audit-logs`) in the sidebar and filter recent actions.
  6. Click **Patient Records** (`/app/patients`) -> click **All Activity Logs** in the top toolbar -> switch filter pills (`All Events`, `Services Delivered`, `Transfers & Releases`, `Visits & Notes`) -> click **Open Record** on an entry.
- **Expected UI response:** `/app/foundation` displays real member counts, branch schedule, and credential verification badge without sprint placeholders; **All Activity Logs** modal opens above the header (`z-[1100]`, zero clipping) and **Open Record** transitions directly into that synthetic patient's 7-Tab Record Modal.
- **Expected stored state:** Context switch updates active session tenant/branch scope; read-only queries strictly reflect active clinic & branch without cross-tenant leakage (zero records from Clinic B or Clinic C appear).
- **Relevant restrictions:** Doctor / Receptionist accounts must NOT gain access to cross-tenant data or organization-wide member suspension/revocation endpoints (`403`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-ADM-02 — Billing Source Reconciliation (`All Sources` / `Clinical` / `Package`) & Safe CSV Export
- **Test ID:** `UAT-ADM-02`
- **Prerequisites:** QA Clinic A contains both Clinical (`INV-QA-A-0001`, `INV-QA-A-0002`) and Package invoices, plus at least one invoice/patient note containing text or test case verifying CSV safety.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.admin.clinica@qa.staging.xoftwarex.com`.
- **Exact click-by-click steps:**
  1. Navigate to **Billing** (`/app/billing`).
  2. Inspect top KPI cards (`Total Billed`, `Total Collected`, `Total Outstanding`, `Packages & Installments`).
  3. Toggle **Source:** -> click **Clinical**, confirm only clinical visit invoices (`INV-QA-A-*`) show; click **Package**, confirm only package installment invoices show with **no double counting**; click **All Sources**.
  4. Enter a `From Date` and `To Date` matching today's Philippine date (`Asia/Manila`) and click **Filter**; then click **Clear Dates**.
  5. Click **Export CSV** and inspect the downloaded `.csv` file in a plain text editor (or spreadsheet).
- **Expected UI response:** Segmented source filters update rows cleanly; KPI totals match visible rows without double-counting package installments; `.csv` downloads with HTTP `200` and UTF-8 data.
- **Expected stored state:** Any cell starting with `=`, `+`, `-`, `@`, tab, or CR is prefixed with a leading single quote (`'`) in the exported CSV stream so spreadsheet formula injection cannot execute.
- **Relevant restrictions:** Non-admin staff without billing capability and Starter Plan clinics must be blocked from `/app/billing` (`403`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### Role 3: Receptionist / Staff (`qa.staff.clinica@qa.staging.xoftwarex.com`)

#### UAT-REC-01 — Patient Registration, Duplicate Detection, Doctor Assignment, Transfer & Release Guard
- **Test ID:** `UAT-REC-01`
- **Prerequisites:** Signed in as `qa.staff.clinica@qa.staging.xoftwarex.com` on `DENTRA QA Clinic A`.
- **Synthetic patient and clinic context:** Synthetic patient `UAT-Test, Lucia Ramos` (`DOB: 1994-05-14`, `Female`, synthetic PH mobile `09175550199`, synthetic email `lucia.ramos.uat@synthetic.staging.dentra.ph`).
- **Exact click-by-click steps:**
  1. From the sidebar click **Patient Records** (`/app/patients`).
  2. Click **Patient Registration** (top toolbar button), enter the synthetic fields for `UAT-Test, Lucia Ramos`, and submit. Reload (`F5`) and verify an automatic `chart_number` was generated and assigned.
  3. Click **Patient Registration** again with the same name & birthdate to verify soft-duplicate warning behavior; cancel without creating a duplicate.
  4. Click the **Unassigned** tab, verify `UAT-Test, Lucia Ramos` appears, then click **Assign** and assign `Dr. Jose Rizal A`. Confirm she moves to **Assigned**.
  5. Click **Open Record** on `UAT-Test, Lucia Ramos`, inspect all **7 Tabs** (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents (N)`, `Timeline & Activity`), click **Edit** in the footer, update address to `UAT Synthetic Address 2, Makati`, save, and reload (`F5`).
  6. Book a future appointment (via **Create Appointment** in profile header or Calendar) for `UAT-Test, Lucia Ramos` with `Dr. Jose Rizal A`.
  7. Attempt **Release Patient** while that active future appointment still exists -> verify clear `409` warning block explaining active future appointments exist.
  8. Cancel the future appointment via Quick View -> return to Patient Profile -> click **Release Patient** with reason `UAT transfer test`, confirm patient returns to **Unassigned**.
- **Expected UI response:** Chart number auto-generated; 7 tabs load cleanly with zero raw JSON or stub badges (`z-[1100]` modal sits above sticky top bar); address update persists after reload; release while future appointment exists is blocked clearly; release after cancellation succeeds and returns patient to `Unassigned`.
- **Expected stored state:** `patients` row stores `email_ciphertext` and `phone_ciphertext` encrypted (zero plaintext in raw DB); `patient_doctor_assignments` closes active row (`is_active = 0`) and `patient_release_logs` records actor, reason, and timestamp.
- **Relevant restrictions:** Receptionist must NOT modify SOAP clinical findings, procedure clinical descriptions, or fee schedules inside clinical encounters; cross-tenant search returns 0 Clinic B/C patients.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-REC-02 — Fixed & Open-Time Appointment Booking, Quick View Tabs & Public Patient Confirmation Loop
- **Test ID:** `UAT-REC-02`
- **Prerequisites:** Synthetic patient `QA-A-0011` (`Angelo Rafael Flores`) exists in `DENTRA QA Clinic A`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.staff.clinica@qa.staging.xoftwarex.com`, synthetic patient `QA-A-0011`.
- **Exact click-by-click steps:**
  1. Click **Calendar** (`/app/calendar`) in the sidebar.
  2. Verify **Month / Week / Day / Agenda** switchers, **Doctors** sidebar filter, **Status** filter checkboxes, and collapsible **Toggle Sidebar** button.
  3. Click **New Appointment** -> search `QA-A-0011` in **Search Assigned Patient** (async query `/app/calendar/patients?q=`) -> check the live Day Volume badge updates for the selected date -> choose `Fixed Slot` (e.g., tomorrow `14:00–15:00`), assign `Dr. Jose Rizal A`, set Purpose of Visit: `Oral Prophylaxis UAT`, enable confirmation request, and click **Save Appointment**.
  4. Click the created calendar event to open the **Appointment Quick View Drawer**: inspect both tabs (**Details** and **Billing & Payments**).
  5. Click **More Options** -> **Copy Link** (verify clipboard/confirmation URL copied) and **Duplicate** -> confirm same-day patient warning appears if same day -> switch appointment type to `Open Time` for the following day -> click **Save Appointment**.
  6. Open the Open-Time appointment in Quick View and verify **Reschedule** is disabled (fixed-slot rule).
  7. Open the copied confirmation URL (or email confirmation link `/confirm-appointment?token=...`) in an incognito browser tab as the patient, confirm Purpose renders **without private clinical notes**, and click **Confirm**.
  8. Refresh **Calendar** and verify the appointment status badge changed to **Confirmed**.
- **Expected UI response:** Async patient search finds `QA-A-0011`; Purpose saves and renders on calendar & public `/confirm-appointment` page; public confirmation displays friendly `Booking Confirmed!`; calendar reflects `Confirmed` upon reload; Quick View `View Patient Record` opens `/app/patients?patient_id=...` modal (never raw JSON).
- **Expected stored state:** `appointments.purpose = 'Oral Prophylaxis UAT'`, `appointment_tokens.consumed_at` populated (`single-use`: reloading link rejects reuse), `appointment_status_histories` logs confirmation; `Send Reminder` obeys 60-second cooldown throttle.
- **Relevant restrictions:** Public confirmation page must leak ZERO private SOAP notes, billing balances, or sibling clinic metadata; unauthenticated `/app/calendar` redirects to `/login`.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-REC-03 — Reception Command Center Check-In, Walk-In Intake, Ticket Slip & Zero-PHI Public Display TV
- **Test ID:** `UAT-REC-03`
- **Prerequisites:** Signed in as `qa.staff.clinica@qa.staging.xoftwarex.com`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, synthetic patient `QA-A-0012` (`Bea Alonzo Garcia`).
- **Exact click-by-click steps:**
  1. Click **Reception / Queue** (`/app/staff/dashboard`) in the sidebar.
  2. Type `QA-A` in `Search appointments...` (`#searchWorkspace`), toggle filter pills (`All`, `In Consultation`, `Waiting`, `Walk-in`, `Done`, `Scheduled`, `No Show`), and confirm rows filter accurately.
  3. On a scheduled/confirmed appointment row click **Check In**; on an existing completed/serving row verify **View** links cleanly to `/app/patients?patient_id=...`.
  4. On the inline **Walk-in** intake card, select `QA-A-0012` (`Bea Alonzo Garcia`), assign `Dr. Jose Rizal A` (or unassigned to test **Assign** row modal), and click **+ Add Walk-in**.
  5. Verify the Walk-in Confirmation Modal opens with exact three controls: **Print Ticket Slip**, **Public Screen**, and **Done**. Click **Print Ticket Slip** (confirm print dialog triggers without error), click **Done** (confirm **no duplicate ticket** created).
  6. Open the Zero-PHI Public Waiting Room TV URL `/display/dentra-qa-clinic-a/dentra-qa-clinic-a-main` in a separate unauthenticated/incognito tab.
- **Expected UI response:** Sequential queue ticket (`W-*` / `A*`) renders in Waiting Queue and Thermal Slip preview; **Public Screen** / `/display/...` updates automatically showing **Ticket Code, Room/Dentist, and Status ONLY**.
- **Expected stored state:** `queue_tickets` row created (`is_walk_in = 1`, `status = 'waiting'`), `appointments.status = 'checked_in'` for checked-in bookings; public display API JSON (`/display/{tenantSlug}/{branchSlug}/state`) contains **zero patient names, charts, emails, phones, or diagnoses**.
- **Relevant restrictions:** Receptionist clicking **Done** must never double-submit `/app/queue/tickets`; unassigned walk-ins require **Assign** before doctor-specific call unless claimed by doctor in DCC.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-REC-04 — Follow-Up Center 6 Legacy Tabs, Filters, Availability Review & Bulk Resend Safety
- **Test ID:** `UAT-REC-04`
- **Prerequisites:** Signed in as `qa.staff.clinica@qa.staging.xoftwarex.com`; at least one pending confirmation or missed/with-balance/ready-to-schedule synthetic appointment in `DENTRA QA Clinic A`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.staff.clinica@qa.staging.xoftwarex.com`.
- **Exact click-by-click steps:**
  1. Click **Follow-Up Center** (`/app/follow-ups`) in the sidebar.
  2. Verify all **6 exact tab labels** render: `All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, `Ready to Schedule`.
  3. Enter a synthetic patient search string and click **Apply**; verify rows filter -> click **Reset** and verify filter clears.
  4. On `Pending` tab, test row actions (`Confirm`, `Send`, `Reschedule`, `Cancel`, `Patient Record`) and confirm modals open/save cleanly.
  5. On `Confirmed` / `Inactive / Missed`, verify **Remind** (`Send Reminder`), **Reschedule**, **Cancel**, **Patient Record**.
  6. On `With Balance`, click **View Billing** and confirm it opens `/app/patients?patient_id=...&tab=billing` directly on that patient's Billing tab.
  7. On `Ready to Schedule`, click **Review Availability**, inspect requested dates, and click **Schedule Appointment** to confirm booking.
  8. Click **Bulk Resend Confirmation Emails**, confirm prompt/safety check, wait < 60s and click again to verify cooldown duplicate suppression.
- **Expected UI response:** All 6 tabs, `Apply`/`Reset`, row buttons, Reschedule/Cancel/Availability modals, and `Bulk Resend Confirmation Emails` respond smoothly; delivery status badges show real outcome (`sent`, `queued`, `skipped_missing_email`, or `failed_*` — never a false success banner on failed transport).
- **Expected stored state:** `notification_deliveries` records accurate status & timestamps strictly scoped to `dentra-qa-clinic-a` / Makati Flagship branch (`DEF-S6-01` branch & membership isolation); `followup.bulk_resend_confirmations` logged to `security_audit_events`.
- **Relevant restrictions:** Doctor role opening Follow-Up Center sees ONLY their assigned/treated patients (cannot view other doctors' unshared patients); Expired Clinic B disables **Bulk Resend Confirmation Emails** (`403 READ_ONLY_MODE`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### Role 4: Doctor (`qa.doctor.clinica@qa.staging.xoftwarex.com`)

#### UAT-DOC-01 — Doctor Command Center (DCC) Live Queue, Availability & Appointment Row Controls
- **Test ID:** `UAT-DOC-01`
- **Prerequisites:** At least one waiting ticket (from `UAT-REC-03`) and one unassigned walk-in or scheduled booking for `Dr. Jose Rizal A` in `DENTRA QA Clinic A`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.doctor.clinica@qa.staging.xoftwarex.com` (`Dr. Jose Rizal A`).
- **Exact click-by-click steps:**
  1. Sign in as `qa.doctor.clinica@qa.staging.xoftwarex.com` -> confirm automatic landing on **Doctor Command Center** (`/app/dcc`).
  2. Toggle doctor availability status: `Break Time` -> verify saved after reload -> switch back to `Available`.
  3. Inspect **Today's Appointments** card: verify status-dependent row buttons render cleanly (`Check In`, `Next Patient`, `Workspace`, `View Record`, `Reschedule`) with zero `—` dead placeholders; click **Full Modal List →** to inspect modal filtering and **Reschedule** (`Save & Schedule`).
  4. Inspect **Pending Walk-ins** card -> click **+ Add Walk-In**, verify modal labels (`Select Patient`, `Assign to Me`, `Cancel`, `Add Walk-in`), or click **Claim** / **Call** on an unassigned waiting ticket.
  5. Click **Next Patient** on the Hero Live Queue card -> verify patient appears in **Now Serving (Chair 1)** with **Workspace**, **Revert**, and **No Show** buttons visible.
  6. Test **Revert** on a freshly called visit (before issuing any invoice) -> confirm patient returns safely to waiting queue and Chair 1 releases; then click **Next Patient** again and click **Workspace**.
- **Expected UI response:** Zero `"Sprint S1-09"` placeholder modals; **Workspace** navigates immediately to `/app/clinical/encounters/{visit_id}` (using real persisted `visit_id`, never a hardcoded fallback).
- **Expected stored state:** `dentist_chair_sessions` toggles `occupied` <-> `available`; `queue_tickets.status` updates `waiting` <-> `current` -> `cancelled` (`no_show`); `patient_visits` row opens with `chief_complaint` inherited from appointment `purpose`.
- **Relevant restrictions:** Booking an appointment from Calendar as a Doctor locks the Dentist dropdown to self (`Locked to Self`); Doctor cannot revert a visit once an invoice is already generated; `staff` user cannot access `/app/dcc` operator actions (`403`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-DOC-02 — Clinical Workspace (EMR), Digital Index Card (`Tdy`), SOAP, 5-Image Cap, Odontogram & Dirty-State Close
- **Test ID:** `UAT-DOC-02`
- **Prerequisites:** Patient actively seated in consultation from `UAT-DOC-01` (`/app/clinical/encounters/{visit_id}`).
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.doctor.clinica@qa.staging.xoftwarex.com`, synthetic seated patient (e.g., `QA-A-0008` `Princess Joy Ramos` or `QA-A-0012`).
- **Exact click-by-click steps:**
  1. Verify the header displays all **4 Financial KPI cards** (`Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`) and bottom sticky toolbar displays all **8 exact buttons**: `+ Add Row`, `Save`, `Docs`, `Notes`, `Revert`, `No Show`, `Complete`, `Close`.
  2. Click **`+ Add Row`**, verify the **Tdy** checkbox defaults checked, select/enter procedure `Class II Composite Restoration`, Tooth `24`, Fee `3200`, Paid `0`.
  3. Before clicking `Save`, click **`Close`** in the sticky toolbar -> confirm the **unsaved-changes warning dialog** appears; choose **Cancel / Stay** so edits are preserved!
  4. Click **`Save`**, wait for save confirmation, then reload (`F5`) and verify row + KPI `Today's Charges = ₱3,200.00` persist.
  5. Enter SOAP notes (`S/O/A/P` or Quick Tags) and verify draft persists after save/reload.
  6. Click **`Docs`**, upload 1 synthetic non-PHI test JPEG/PNG image (`Upload Attachment`), confirm `1 / 5` photo badge renders and clicking thumbnail **View** loads image securely; attempt uploading a 6th image beyond `5` (verify rejected cleanly with 5-image limit error).
  7. Scroll to **Odontogram**, mark condition `Caries` on tooth `16` (Adult Permanent `11–48`), switch dentition view to Pediatric (`51–85`), save/reload and confirm persistence.
  8. Click **`Complete`**, optionally set recall follow-up interval, submit completion -> verify Official Receipt Modal opens, chair releases, treatment row locks (`completed`), and editing locked row requires an audited `edit_reason` (`LedgerEditLog`) / SOAP amendment requires post-completion **Notes & Amendments**.
- **Expected UI response:** All 8 toolbar icons render crisply (no broken emoji glyph boxes); dirty-state `Close` protects unsaved edits; 5-image cap enforces strictly; `Complete` finalizes visit, locks ledger & SOAP, releases chair, and shows Receipt Modal cleanly.
- **Expected stored state:** `visit_treatment_ledgers.tdy = 1`, `clinical_notes.is_locked = 1`, `visit_attachments` stored in private `storage/app/private/tenants/{id}/...`, `patient_tooth_records` stores valid FDI tooth `16`, `invoices` created/linked cleanly (`₱3,200.00`), `dentist_chair_sessions.status = 'available'`.
- **Relevant restrictions:** Receptionist (`staff`) must NEVER be able to add rows or edit procedure/fee columns (`403 UNAUTHORIZED_CLINICAL_MODIFICATION` server-side — payment amount edits only when permitted); cross-tenant doctor gets `404` on `/attachments/{id}`.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-DOC-03 — Patient Encrypted Medical Alerts & Notes / History
- **Test ID:** `UAT-DOC-03`
- **Prerequisites:** Signed in as `qa.doctor.clinica@qa.staging.xoftwarex.com`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, synthetic patient `QA-A-0001`.
- **Exact click-by-click steps:**
  1. Open **Patient Records** (`/app/patients`), click **Open Record** on `QA-A-0001`.
  2. Click **Allergies / Medical Alerts** edit control (Doctor-authorized), enter synthetic alert `Latex sensitivity (UAT synthetic)` and `Hypertension precaution (UAT)`, and save.
  3. Reload (`F5`), reopen `QA-A-0001`, verify alert banner renders clearly; inspect **Timeline & Activity** tab.
  4. Verify an authorized database auditor sees ONLY encrypted ciphertext in `patients.allergies_ciphertext` / `medical_alerts_ciphertext` and zero clinical alert text inside `security_audit_events`.
- **Expected UI response:** Decrypted banner shows immediately to authorized clinician; non-clinical roles see appropriate restricted handling without raw error traces.
- **Expected stored state:** `patients.allergies_ciphertext` and `medical_alerts_ciphertext` non-null ciphertext strings; zero plaintext clinical allergies in logs or audit tables.
- **Relevant restrictions:** Expired Clinic B blocks updating medical alerts (`403 READ_ONLY_MODE`); doctors from Clinic B/C cannot view `QA-A-0001` (`403`/`404`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-DOC-04 — Mobile Viewport (`390x844`), Modal Stacking (`Esc` Key) & Keyboard Focus Preservation
- **Test ID:** `UAT-DOC-04`
- **Prerequisites:** Browser DevTools device emulation set to `390 x 844` (iPhone 13/14 Pro viewport) and desktop `1440 x 900` for Escape modal stacking check.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.doctor.clinica@qa.staging.xoftwarex.com` (or `qa.staff.clinica@qa.staging.xoftwarex.com`), synthetic patient `QA-A-0009`.
- **Exact click-by-click steps:**
  1. At `390x844`, visit `/app/dcc` -> confirm Hero card, Live Queue controls, Today's Appointments cards, and **Call Next** / **Next Patient** wrap without horizontal overflow (`scrollWidth <= clientWidth`).
  2. At `390x844`, visit an open `/app/clinical/encounters/{visit}` -> confirm the **8 sticky bottom toolbar buttons** wrap cleanly into a readable pill layout without clipped icons or hidden **Complete**/**Close** controls.
  3. At `390x844`, visit `/app/calendar`, open Mobile Month Picker -> drill into **Day** view -> tap an event -> verify Quick View Drawer overlays cleanly at `z-[1100]+` (`width <= 390px`).
  4. **Modal Stacking Test (Desktop `1440x900`):** Navigate to `/app/patients`, click **Open Record** on `QA-A-0009`, switch to **Package** tab, click **Avail Package Now** (or **Record Payment**) to open child modal ON TOP of parent Patient Profile modal.
  5. Press the keyboard `Escape` key ONCE -> confirm **ONLY the child modal closes**, while the parent Patient Profile modal remains open on `QA-A-0009`!
- **Expected UI response:** Zero horizontal page scroll on mobile; stacked modals preserve parent patient selection cleanly on `Esc` without closing the underlying Patient Profile.
- **Expected stored state:** No unintended API submission or state reset triggered on `Esc` or mobile drawer toggle.
- **Relevant restrictions:** `Escape` must not close the modal mid-flight (`isSubmitting = true`) to avoid orphaned partial UX states.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### Role 5: Authorized Billing Personnel (`qa.staff.clinica@qa.staging.xoftwarex.com` with Billing Delegation)

#### UAT-BIL-01 — Clinical Invoice Partial/Full Payment, Print View & Receipt Email Dispatch
- **Test ID:** `UAT-BIL-01`
- **Prerequisites:** Completed encounter from `UAT-DOC-02` has an unpaid clinical invoice (`₱3,200.00`), or seeded clinic invoice with open balance in `DENTRA QA Clinic A`.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.staff.clinica@qa.staging.xoftwarex.com`, synthetic patient `QA-A-0012` / unpaid clinical invoice.
- **Exact click-by-click steps:**
  1. Navigate to **Billing** (`/app/billing`) and filter by **Unpaid / Partial** + **Source: Clinical**.
  2. Click **Receipt / History** on an unpaid invoice -> verify itemized services, unpaid balance styling, then click **Close**.
  3. Click **Record Payment** on the invoice -> enter Amount `1200`, Method `Cash`, click **Record Payment**.
  4. Reload (`F5`) and verify invoice status shows `Partial`, `Amount Paid: ₱1,200.00`, `Balance Due: ₱2,000.00`.
  5. Click **Record Payment** again -> attempt entering `5000` (overpayment > `2000` balance) -> verify rejected cleanly; then pay remaining `2000` via `Maya` with reference `MAYA-UAT-001` -> verify invoice transitions to **Paid (`₱0.00`)**.
  6. Click **Receipt / History** -> test **Print Receipt** / **Print View** -> test **Email Receipt** (verify honest delivery feedback in toast & audit log).
  7. Attempt clicking **Void Invoice** as Receptionist -> verify button is hidden/disabled (Admin/Owner only).
- **Expected UI response:** Multi-tender POS payments update `Amount Paid` & `Balance Due` in real time; overpayment blocked; Paid vs Unpaid receipt print view displays distinct paid stamp and tender lines; void action withheld from non-admin staff.
- **Expected stored state:** Two rows in `payment_transactions` (`cash ₱1,200.00` + `maya ₱2,000.00`), `invoices.payment_status = 'paid'`, `balance_due = 0.00`, `notification_deliveries` row written with actual email delivery state (`sent`/`failed_*`).
- **Relevant restrictions:** Staff without `clinic_billing` delegation or operating under Clinic B (Expired) or Clinic C (Starter) cannot record billing payments (`403`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-BIL-02 — Patient Package Enrollment & Installment Payment Ledger (Inside Patient Profile & Workspace)
- **Test ID:** `UAT-BIL-02`
- **Prerequisites:** `UAT Ceramic Aligners Teen Pack` (`₱50,000.00`, `10% OFF`, net `₱45,000.00`, `Installment`) active in catalog; synthetic patient `QA-A-0015` (`Jerome Alexander Tan`) with no active package.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, actor `qa.staff.clinica@qa.staging.xoftwarex.com`, synthetic patient `QA-A-0015`.
- **Exact click-by-click steps:**
  1. Open **Patient Records** (`/app/patients`) -> **Open Record** on `QA-A-0015` -> switch to **Package** tab.
  2. Verify empty state shows **Avail Package Now** -> click it -> choose `UAT Ceramic Aligners Teen Pack`, add note `UAT installment plan`, click **Enroll Patient**.
  3. Confirm summary updates to `Contract: ₱50,000.00`, `Discount: -₱5,000.00`, `Total Payable: ₱45,000.00`, `Remaining Balance: ₱45,000.00`, `Status: ACTIVE`.
  4. Verify attempting to enroll a second package on the same patient without explicit replacement guard is blocked cleanly (`422`), preserving `QA-A-0015`'s existing enrollment.
  5. Click **Record Payment** -> enter Amount `15000`, Remarks `Downpayment`, Method `Cash`, click **Record Payment**.
  6. Reload (`F5`), reopen `QA-A-0015` -> **Package** tab -> confirm **Package Payment History** lists `₱15,000.00`, previous balance `₱45,000.00`, new balance `₱30,000.00`, linked invoice `INV-*`, and official receipt reference.
  7. Open `/app/billing`, filter **Source: Package**, and verify the installment invoice matches `₱15,000.00` without inflating Clinical encounter totals.
- **Expected UI response:** All operations execute smoothly inside the Patient Profile **Package** tab without losing patient selection; balance decrements immediately and renders cleanly in **Package Payment History**.
- **Expected stored state:** `patient_packages` (`remaining_balance = 30000.00`, `amount_paid = 15000.00`), `package_payments` (`status = 'completed'`), `invoices` (`source_type = 'package'` item), `payment_transactions` (`₱15,000.00`).
- **Relevant restrictions:** Installment overpayment (> `remaining_balance`) is rejected; Starter Clinic C & Expired Clinic B are blocked from enrollment/payments.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### Role 6: Expired Subscription Read-Only Operator (`qa.staff.clinicb@qa.staging.xoftwarex.com` / `qa.doctor.clinicb@qa.staging.xoftwarex.com` on `QA Clinic B`)

#### UAT-EXP-01 — Historical Record Continuity vs Write Lockdown (`DEF-S5-01` & `READ_ONLY_MODE`)
- **Test ID:** `UAT-EXP-01`
- **Prerequisites:** `DENTRA QA Clinic B` seeded in `EXPIRED` state (`expires_at: 2026-10-17`).
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic B`, actors `qa.staff.clinicb@qa.staging.xoftwarex.com` & `qa.doctor.clinicb@qa.staging.xoftwarex.com`, historical synthetic patients `QA-B-0001..0004` and pre-booked `QA-B-0006`.
- **Exact click-by-click steps:**
  1. Sign in as `qa.staff.clinicb@qa.staging.xoftwarex.com`. Confirm persistent **Read-Only Mode** subscription notice banner renders clearly across pages.
  2. Visit **Patient Records** (`/app/patients`) -> confirm **Patient Registration** button is disabled/read-only gated -> click **Open Record** on `QA-B-0001` -> inspect all **7 Tabs** (`Appointments`, `Treatment Ledger`, `Billing` showing `INV-QA-B-0001`, `Package`).
  3. On `QA-B-0001` **Package** tab (`DEF-S5-01` regression check): confirm **Avail Package Now** button is **NOT clickable** and instead displays `Enrollment Disabled (Read-Only Mode)`.
  4. Visit **Clinic Packages** (`/app/billing/packages`): confirm historical package appears with badge `Historical Read-Only View` and no `Create Package`, `Edit`, or `Archive` actions.
  5. Visit **Billing** (`/app/billing`): confirm historical `INV-QA-B-0001..0004` are visible for audit, while `Record Payment`, `Email Receipt`, and `Void Invoice` are disabled.
  6. Visit **Calendar** (`/app/calendar`): verify historical completed appointments and today's pre-booked slots are readable, while **New Appointment** and **Check In** are disabled/blocked.
- **Expected UI response:** Historical records remain 100% readable for patient continuity and audit; all write CTAs (including empty-state Package enrollment `DEF-S5-01`) are disabled or cleanly suppressed.
- **Expected stored state:** Direct browser or DevTools replay of any mutation (`POST /app/patients`, `POST /app/appointments`, `POST /app/patients/{id}/packages/enroll`, `POST /app/billing/invoices/{id}/payments`, `POST /app/clinical/encounters/{id}/ledger`) returns HTTP `403 READ_ONLY_MODE` with **0 rows modified** in MySQL.
- **Relevant restrictions:** Doctor (`qa.doctor.clinicb`) opening historical `/app/clinical/encounters/{visit}` can read locked Sept/Oct SOAP notes & tooth records but cannot save ledger rows, upload images, or alter odontogram (`403 READ_ONLY_MODE`).
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

#### UAT-EXP-02 — Cross-Tenant Isolation From Expired Clinic B Against Active Clinic A
- **Test ID:** `UAT-EXP-02`
- **Prerequisites:** User signed in strictly under `DENTRA QA Clinic B` (`qa.doctor.clinicb@qa.staging.xoftwarex.com`).
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic B` actor attempting direct URL navigation to a known Clinic A patient/visit/invoice ID observed earlier.
- **Exact click-by-click steps:**
  1. Note a numeric patient ID and visit ID from `UAT-DOC-02` in Clinic A.
  2. In a separate private window signed in as `qa.doctor.clinicb@qa.staging.xoftwarex.com`, attempt direct URL access to `/app/patients?patient_id={ClinicA_patient_id}` and `/app/clinical/encounters/{ClinicA_visit_id}`.
  3. Attempt searching for Clinic A synthetic patient `Juan Carlos Dela Cruz` (`QA-A-0001`) in Clinic B Patient Directory.
- **Expected UI response:** Direct cross-tenant visit/patient endpoints fail cleanly with `403` / `404` Restricted Access screen; directory search returns 0 Clinic A patients.
- **Expected stored state:** Zero Clinic A PII/PHI leaked in HTML, Inertia JSON props, network responses, or error pages; optional security denial audit recorded cleanly.
- **Relevant restrictions:** Cross-tenant access must never degrade silently into fallback data.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### Role 7: Starter Plan Operator (`qa.staff.clinicc@qa.staging.xoftwarex.com` / `qa.owner.clinicc@qa.staging.xoftwarex.com` on `QA Clinic C`)

#### UAT-STR-01 — Starter Tier Core Access vs Clean Pro Upgrade Gates (`PLAN_UPGRADE_REQUIRED`)
- **Test ID:** `UAT-STR-01`
- **Prerequisites:** `DENTRA QA Clinic C` seeded in `ACTIVE — clinic-starter` (`appointments`, `patients` entitlements only; no `emr` or `clinic_billing`).
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic C`, actors `qa.staff.clinicc@qa.staging.xoftwarex.com` & `qa.owner.clinicc@qa.staging.xoftwarex.com`, synthetic patients `QA-C-0001..0006`.
- **Exact click-by-click steps:**
  1. Sign in as `qa.staff.clinicc@qa.staging.xoftwarex.com`.
  2. Navigate to **Patient Records** (`/app/patients`) and **Calendar** (`/app/calendar`) -> confirm creating/viewing patients and fixed appointments works normally.
  3. Open a Calendar event Quick View -> click **Billing & Payments** tab -> confirm clean plan upgrade notice renders (and check browser console/network: **zero red HTTP 403 console error noise**!).
  4. Verify **Check In** / queue / clinical billing sidebar actions are hidden or gated cleanly.
  5. Manually navigate in the address bar to `/app/billing` and `/app/billing/packages`.
- **Expected UI response:** Patients & Calendar operate cleanly; Quick View Billing tab renders friendly upgrade prompt via HTTP `200` (`can_view_billing: false`); direct URL hits to `/app/billing` or `/app/billing/packages` display the styled **Clinic Pro Plan Required (`HTTP 403 • PLAN_UPGRADE_REQUIRED`)** screen (`Errors/RestrictedAccess.tsx`) with **Return to Clinic Dashboard** button (no Laravel raw crash page).
- **Expected stored state:** Direct POST attempts to `/app/billing/packages` or `/app/billing/...` fail closed with `403 PLAN_UPGRADE_REQUIRED` and `0` database mutations.
- **Relevant restrictions:** Starter tier may register patients and manage appointments, but EMR, Odontogram, Queue, Packages, and POS Billing remain locked until Clinic Pro entitlement activates.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

## 3. Master End-to-End Clinic Journey & Historical Record UAT Scripts

### UAT-E2E-01 — Complete Single-Patient Lifecycle (Registration -> Confirmation -> Queue -> Clinical Workspace -> Billing -> Package -> Void -> Follow-Up)
- **Test ID:** `UAT-E2E-01`
- **Prerequisites:** Clean session on `DENTRA QA Clinic A` (Active Pro) with Clinic Owner, Receptionist, and Doctor logged in across three separate browser profiles/incognito sessions.
- **Synthetic patient and clinic context:** Clinic `DENTRA QA Clinic A`, new synthetic patient `Journey-UAT, Mateo Santos` (`DOB: 1991-03-22`, `Male`, synthetic phone `09178880246`, synthetic email `mateo.journey.uat@synthetic.staging.dentra.ph`).
- **Exact click-by-click steps:**
  1. **[Receptionist]** Register `Journey-UAT, Mateo Santos` in **Patient Records** -> assign to `Dr. Jose Rizal A` -> verify appears under **Assigned**.
  2. **[Receptionist]** Book Fixed 1-Hour Appointment in **Calendar** with Purpose `Root Canal & Crown Consult`, confirmation required -> verify confirmation delivery created.
  3. **[Patient Incognito]** Open public `/confirm-appointment?token=...` link -> confirm booking -> verify Calendar reloads as **Confirmed**.
  4. **[Receptionist]** Open `/app/staff/dashboard`, click **Check In** -> verify Thermal Slip modal (`Print Ticket Slip` / `Done`) and confirm waiting ticket shows on `/display/dentra-qa-clinic-a/dentra-qa-clinic-a-main`.
  5. **[Doctor]** Open `/app/dcc`, ensure `Available`, click **Next Patient** -> verify Chair 1 **Now Serving** -> click **Workspace**.
  6. **[Doctor]** In `/app/clinical/encounters/{visit}`, add treatment row (`Oral Prophylaxis`, `₱2,500.00`, `Tdy` checked), save SOAP notes, upload 1 non-PHI photo, mark tooth `16` Caries on Odontogram, then click **`Complete`** with recall follow-up -> close Receipt Modal.
  7. **[Billing / Receptionist]** Open `/app/billing`, pay `₱1,000.00` Cash against the new clinical invoice -> confirm `Partial` (`Balance Due: ₱1,500.00`).
  8. **[Billing / Receptionist]** Open Patient Profile **Package** tab -> click **Avail Package Now** -> enroll in `UAT Ceramic Aligners Teen Pack` (`₱45,000.00` net) -> click **Record Payment** (`₱15,000.00` Cash -> `₱30,000.00` remaining).
  9. **[Clinic Owner]** Open `/app/billing`, filter **Package** -> void the `₱15,000.00` package invoice with reason `E2E UAT verification reversal` -> confirm Package remaining balance restores to `₱45,000.00`, while Clinical invoice remains `Partial ₱1,500.00` untouched.
  10. **[Receptionist]** Open **Follow-Up Center** (`/app/follow-ups`), verify patient's scheduled recall / follow-up balance appears under **With Balance** and **All**.
- **Expected UI response:** Every handoff across Reception -> TV Display -> Doctor DCC -> Clinical Workspace -> Billing -> Packages -> Follow-Up Center works end-to-end without page dead-ends, wrong patient context, or double-counted balances.
- **Expected stored state:** Patient encrypted in `patients`, active `patient_doctor_assignments`, consumed `appointment_tokens`, `done` `queue_tickets`, locked `patient_visits` + `clinical_notes`, private `visit_attachments`, `patient_tooth_records`, separate Clinical `partial` invoice (`₱1,500.00` due) & Voided Package invoice (`₱45,000.00` restored), and `security_audit_events` trail complete.
- **Relevant restrictions:** After every role reload (`F5`) and re-login, values match identically; zero Clinic A records appear when switching to Clinic B or Clinic C.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

### UAT-MIG-01 — Historical Migrated Patient Record Continuity Check (Non-Production Sanitized / Authorized Staging Verification)
- **Test ID:** `UAT-MIG-01`
- **Prerequisites:** Sanitized dry-run / authorized non-production legacy SQL migration executed into an isolated test clinic using `dentra:migrate-legacy --source=... --backup-proof=... --sanitize --batch=...` (only after VPS backup proof & owner approval for staging).
- **Synthetic patient and clinic context:** Sanitized migrated legacy patient cohort (e.g., `SyntheticPatient*` or authorized migrated legacy chart ID `#4`, `#12`, `#27`, `patient_packages` `#4..6`, invoices `#1291`, `#1293`).
- **Exact click-by-click steps:**
  1. Sign in as Clinic Owner / Doctor in the sanitized rehearsal tenant.
  2. Open **Patient Records** (`/app/patients`), select a migrated patient holding historical `medical_records`, `treatment_ledgers`, `patient_tooth_records`, `patient_packages`, and `visit_attachments`.
  3. Inspect **Overview**, **Package** (verify historical `remaining_balance` matches Section 4 of `09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`), **Treatment Ledger**, **Billing** (confirm `invoices` totals & `₱0.00` balance on `EX-06` invoices `#1291, #1293, #1297, #1306`), and **Documents** tab.
  4. Download/open a migrated attachment (`visit_attachments` `#2` or `#4`) as the authorized Doctor, then attempt opening the same attachment URL as Reception `staff` and cross-tenant Doctor.
- **Expected UI response:** Migrated encounters appear cleanly in **Treatment Ledger** and **Timeline** as historical locked records; attached X-ray/photo opens cleanly for Doctor (`200`), and shows no dangling links for intentionally excluded missing/orphan attachments (`#1`, `#5`).
- **Expected stored state:** PII fields encrypted (`22/22` AES-256-GCM ciphertext), `legacy_id_crosswalks` records deterministic mapping, total clinic financials reconcile to `₱138,380.00` billed / `₱113,560.00` paid / `₱24,820.00` due and `₱455,000.00` package contracts / `₱318,050.00` remaining; unauthorized attachment access returns `403` (staff) / `404` (cross-tenant).
- **Relevant restrictions:** Must NEVER be executed against live staging/production until Section 4 approvals below and Doc 11 backup/infrastructure prerequisites are signed off.
- **Pass/fail recording:** `[ ] PASS    [ ] FAIL` — Notes: `_________________________________________`
- **Screenshot/evidence reference:** `____________________________________________________`
- **Human reviewer and sign-off:** Name: `______________________` Date: `____________` Signature: `____________`

---

## 4. Separate Historical Migration Clinical & Accounting Exception Acceptance Checklist

Before executing any non-sanitized legacy SQL import (`clinic_db.sql`, `1,896,187` bytes, SHA-256 `be5735ce2cb87f4da80d6d05c020e7fd3a7e00d198155299740a8565749bd6e1`), **Clinical Leadership, Accounting, IT/Ops, and the Clinic Owner** must independently review each exception documented in [`09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`](./09-HISTORICAL-DATA-EXCEPTION-REGISTER.md) and record explicit disposition approval below.

> [!IMPORTANT]
> **Reconciliation Policy Statement & Resolution of Reported `₱455,000` vs. `₱455,300` Question:** DENTRA V2 preserves authoritative legacy invoice totals (`₱138,380.00`), payment transactions (`₱74,810.00`), package-paid receipts (`₱38,750.00`), outstanding AR (`₱24,820.00`), package contracts (`₱455,000.00`), and remaining package liability (`₱318,050.00`) **without inventing synthetic transactions**. Specifically on `clinic_db.sql` `package_payments`: total gross rows equal `12` (`₱32,050.00`), comprising **`11` `completed` rows (`₱31,750.00`)** plus **`1` `draft` row (`#888`, `₱300.00`, `patient_package_id = 34`, `payment_date = 2026-09-14`)**. Because `pp=34` already retains `₱3,750.00` remaining balance (`₱5,000.00` contract less `₱1,250.00` from completed installments `#224, #663, #664`; draft `#888` was never posted), the exact reconciliation identity is **`₱318,050.00` remaining liability + `₱31,750.00` completed `package_payments` + `₱105,200.00` pre-ledger collections (`pp=4, 5, 6, 27`) = `₱455,000.00`** (`₱0.00` unexplained variance; the apparent `+₱300.00` difference was unposted draft `#888`). Approving an item below authorizes the documented V2 treatment (preserve, quarantine, or normalize).

| Exception ID | Legacy Source Anomaly & Count / Peso Impact | Proposed V2 Disposition (`09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`) | Required Reviewer Role(s) | Decision (`APPROVE` / `HOLD` / `REMEDIATE`) | Reviewer Name & Sign-Off Date |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EX-01** | `invoice_items`: `615` orphan line items (`₱1,571,070.00` across `433` purged `invoice_id`s `44..1320`) | Skip orphan line items from live AR (`54` valid items = `₱74,810.00` imported); retain read-only offline SQL archive | Accounting + Clinic Owner | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-02** | `visit_services`: `24` orphan rows (`₱57,500.00` pointing to deleted `visit_id`s `203..222`, `234..237`) | Exclude orphan rows from live encounter ledgers (`7` valid rows = `₱3,250.00` imported) | Clinical Director + Accounting | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-03** | `queue_tickets`: `21` rows with blank status (`0/21` completed, `5/21` with `started_at`) | Normalize blank historical queue tickets to `'cancelled'` so zero ghost patients appear in active Waiting/DCC lists | Clinic Owner | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-04** | `invoices`: `18` `paid` rows lacking `payment_transactions` (`16` `INV-PKG-*` = `₱38,750.00` + `2` zero-peso clinical `#856,#868`) | Preserve `amount_paid = total` (`₱38,750.00`) without fabricating synthetic `payment_transactions` rows | Accounting + Clinic Owner | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-05** | `invoices`: `12` partial invoices (`#995..1051 x10, #1276, #1278`) where `invoice.total` (`₱41,720.00`) exceeds line-item sum (`₱16,900.00`) | Preserve `invoice.total` as authoritative AR (`balance_due = ₱24,820.00`, accounting for 100% of open AR) | Accounting | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-06** | `invoices`: `4` rows (`#1291 ₱1,600`, `#1293 ₱1,600`, `#1297 ₱400`, `#1306 ₱499.99`, total `₱4,099.99`) with legacy status `'partial'` despite `100%` matching payments | V2 computes `balance_due = ₱0.00`; Accounting must decide whether to retain `'partial'` tag or authorize normalizing status to `'paid'` | Accounting | `[ ] RETAIN 'partial'` `[ ] NORMALIZE 'paid'` | `_________________________` |
| **EX-07** | `patient_packages`: `4` enrollments (`pp=4, 5, 6, 27`) showing `₱105,200.00` implied pre-ledger collections vs **`11` `completed` `package_payments` (`₱31,750.00`)** + **`1` `draft` (`#888`, `₱300.00`, `pp=34`)** (`12` gross rows = `₱32,050.00`) | Preserve exact `contract_amount` (`₱455,000.00`) and `remaining_balance` (`₱318,050.00`) (`₱318,050 + ₱31,750 completed + ₱105,200 pre-ledger = ₱455,000`); draft `#888` (`₱300`) excluded/non-posted; Accounting & Clinic Owner verify `pp=4,5,6,27` against clinic paper ledgers | Accounting + Clinic Owner | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-08** | `package_payments`: `8` rows (`#592..595, #599..602`, `₱30,500.00`) referencing purged staff IDs | Preserve payment amounts losslessly and attribute `recorded_by_user_id` to accountable default clinic admin actor | Accounting | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-09** | `visit_attachments`: `#1` (`visit_id=430`, `101,018 B` missing from disk) & `#5` (`visit_id=0`, `105,295 B` orphan visit); `#2, #4` verified SHA-256 | Block/quarantine `#1` & `#5` so zero broken links enter EMR; clinic IT checks host backups for file `#1` & encounter link for `#5` before live import | Clinical Director + IT | `[ ] APPROVE` `[ ] SEARCH BACKUPS` | `_________________________` |
| **EX-10** | `treatment_session_items`: `#44` non-FDI tooth `'3'`, plus `35` card-only unlinked sessions (`39` items) & `402`/`461` orphans | Keep `'3'` in text `visit_treatment_ledgers` only (exclude from FDI `11–48`/`51–85` Odontogram); quarantine unlinked card-only sessions to prevent double-billing | Medical Director / Lead Dentist | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-11** | `users`: `3` non-E164 legacy phone strings (`#33, #34, #35`) | Encrypt safely via `AES-256-GCM` fallback envelope; Reception confirms/updates mobile numbers on patient's next check-in | Clinic Owner | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-12** | Orphan FKs: `3` `patient_visits` missing appt/queue, `1` `medical_records#289` purged doctor `#666`, `10` orphan patient links in assignments/releases/invites, `10` `legacy_unknown` appts, `1` `'transferred'` appt | Null stale FKs on visits, bind `#289` to default doctor, map `'transferred' -> 'needs_reschedule'`, skip `10` orphan patient rows | Medical Director + Clinic Owner | `[ ] APPROVE` `[ ] HOLD` | `_________________________` |
| **EX-13** | `prescriptions` (`rx_id 82..91` pointing to purged `medical_records 143..152`); `treatment_plan_items` (`2` open `scheduled` rows `#1118, #1119` @ `₱500.00` + `22` `completed`) | Quarantine `10` orphaned Rx rows in offline SQL archive; Clinical Director confirms whether open plan items `#1118, #1119` remain active care plans or close historically | Medical Director / Lead Dentist | `[ ] APPROVE` `[ ] RE-ENTER #1118/#1119` | `_________________________` |

---

## 5. Final Release Gate Sign-Off Sheet (Human Authorization Required — Status: PENDING)

*Status: **PENDING HUMAN ACCEPTANCE.** Completion of local automated suites does NOT check these boxes or grant staging/production cutover authorization. Sign only after approved staging deployment of `integrate/ws1-012-final-acceptance`, role-based human UAT execution, and Section 4 Clinical + Accounting migration disposition sign-off are complete.*

| Gate Approval Role | Print Name | Scope Covered | Verdict (`GO` / `NO-GO`) | Signature & Date |
| :--- | :--- | :--- | :--- | :--- |
| **Clinical Director / Lead Dentist** | `_____________________` | `UAT-DOC-01..04`, `UAT-MIG-01`, Clinical Exceptions (`EX-02, 09, 10, 12, 13`) | `[ ] GO   [ ] NO-GO` | `____________________` |
| **Accounting / Billing Lead** | `_____________________` | `UAT-BIL-01..02`, `UAT-ADM-02`, Financial Exceptions (`EX-01, 02, 04..08`) | `[ ] GO   [ ] NO-GO` | `____________________` |
| **Reception / Operations Lead** | `_____________________` | `UAT-REC-01..04`, `UAT-E2E-01`, Public Display & Confirmation Loop | `[ ] GO   [ ] NO-GO` | `____________________` |
| **Clinic Owner / Authorized Sponsor** | `_____________________` | `UAT-OWN-01..02`, `UAT-EXP-01..02`, `UAT-STR-01`, Final Migration & Cutover Approval | `[ ] GO   [ ] NO-GO` | `____________________` |

