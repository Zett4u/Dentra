# DENTRA V2 — Playwright E2E Test Catalog & Sequential Execution Guide

**Document ID:** `docs/testing/DENTRA_PLAYWRIGHT_TEST_CATALOG.md`  
**Phase:** Phase 3 — Test Infrastructure & Module-by-Module Catalog  
**Date:** 2026-11-24  
**Runner Environment:** `flexzone-chromium:test` (`/usr/bin/chromium`, Playwright 1.65.1) against `http://127.0.0.1:8000` (`dentra-web`, `dentra-s0-mysql`, `dentra-s0-redis`)

---

## 1. Execution Principles & Strict Proof Standards

Per Section 7 and Section 10 of the Master Acceptance Instruction:
1. **No Opaque Single-Test Shortcut:** Each module (`Module 1` through `Module 14`) has its own dedicated Playwright test suite and database verification assertions, executed **one module at a time** with an explicit STOP and review gate after each module.
2. **Real User Interaction + Independent DB Proof:** Every test case must execute real browser interactions (clicks, form fills, modal submissions, keyboard navigation), verify persisted state across a full page reload (`page.reload()`), and independently verify the MySQL database state (`patients`, `patient_doctor_assignments`, `patient_release_logs`, `appointments`, `queue_tickets`, `dentist_chair_sessions`, `patient_visits`, `clinical_notes`, `clinical_note_amendments`, `tooth_conditions`, `visit_treatment_ledgers`, `ledger_edit_logs`, `visit_attachments`, `clinic_packages`, `patient_packages`, `package_payments`, `invoices`, `payment_transactions`, `clinical_follow_ups`, `notification_deliveries`, `security_audit_events`).
3. **6-Viewport Responsive Verification on Every Module:**
   - `360x800` (Small Android)
   - `390x844` (Standard Mobile)
   - `430x932` (Large Mobile)
   - `768x1024` (Tablet Portrait)
   - `1024x768` (Tablet Landscape)
   - `1440x900` (Desktop)
4. **Data & Forensic Safety:**
   - Original forensic evidence for `INV-20261124-0001` (`invoices.id = 5`, `payment_transactions.id = 3`, `package_payments.id = 3`, `patient_packages.id = 1`, `patient_visits.id = 25`, `security_audit_events.id = 4451`) is **never** modified or deleted.
   - All module tests use isolated synthetic test records (`UAT-MOD*` / `qa.*`) and clean up only their own disposable test fixtures.

---

## 2. Sequential Module-by-Module Playwright Test Catalog

### Phase 4 — Module 1: Authentication, Onboarding, Organization Provisioning, Subscription State, Unpaid Account Handling & OIDC
- **Spec File:** `tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts`
- **Companion Backend/DB Suite:** `tests/Feature/Auth/XoftwareSSOFlowTest.php`, `tests/Feature/Auth/AutomaticClinicOnboardingTest.php`, `tests/Feature/AuthorizationAndEntitlementRepairTest.php`
- **Test Cases:**
  - `PW-MOD01-01`: Unauthenticated direct route access (`/app/home`, `/app/patients`, `/app/dcc`, `/app/billing`, `/app/admin`) redirects to `/login` with zero tenant data leakage.
  - `PW-MOD01-02`: OIDC PKCE S256 redirect (`GET /auth/xoftware-redirect`) generates `code_challenge_method=S256`, `state`, and `nonce`; rejects invalid/mismatched/replayed `state` or `nonce` on `/auth/xoftware-callback`.
  - `PW-MOD01-03` **(Critical Unpaid Account Test):** Authenticate an organization account where payment has NOT been completed (`commercial_status = 'unpaid'` / `'pending_payment'` / `'none'` or `authorized = false`) -> verify provisioning is denied (`ERR_NO_CLINIC_ENTITLEMENT`) or held in unpaid/read-only state, and **never** displays `Pro Plan Active`.
  - `PW-MOD01-04` **(Trial vs. Paid Active Distinction Test):** Authenticate an organization on an unpaid Trial (`commercial_status = 'trial'`, `SubscriptionState::TRIAL`) -> verify UI badge explicitly displays `Trial` (never `Pro Plan Active`), and verify missing `plan_code` never silently defaults to paid `clinic-pro`.
  - `PW-MOD01-05` **(Unpaired OIDC Claim Fallback Safety Test):** When M2M pairing is unpaired/offline, verify an OIDC organization claim without verified active commercial status cannot fabricate an active paid `Pro` subscription.
  - `PW-MOD01-06`: Canonical logout (`POST /logout` via `#user-menu-button` -> `menu-logout-button`) invalidates session, regenerates CSRF token, and blocks back-button access to `/app/*`.
  - `PW-MOD01-07`: 6-viewport responsive check (`360x800` to `1440x900`) on `/login` and account menu.

---

### Phase 5 — Module 2: Tenant Context, Branch Context, RBAC, Dentist Verification & Entitlements
- **Spec File:** `tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts`
- **Test Cases:**
  - `PW-MOD02-01`: Multi-branch context switching (`POST /app/context/switch-branch`) and multi-tenant switching (`POST /app/context/switch-tenant`) isolate patients, appointments, queues, and invoices to the active tenant/branch.
  - `PW-MOD02-02`: Role boundary enforcement across `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`, and `platform_operator` (both UI visibility and direct backend route probes).
  - `PW-MOD02-03`: Dentist verification gate in `team_based` mode: Unverified dentist is blocked (`403`) from DCC chair calls, SOAP note signing, Odontogram edits, Treatment Ledger procedure authoring, and Visit completion; once verified by Admin (`POST /app/foundation/dentists/{id}/verify`), all clinical workflows unlock immediately.
  - `PW-MOD02-04`: All-in-One Access Mode (`solo_practice`): Owner/Admin clinician in `solo_practice` mode executes both administrative and clinical workflows without role errors while preserving tenant isolation and audit attribution.
  - `PW-MOD02-05`: Subscription plan entitlement gates: Starter (`clinic-starter`) vs. Active Pro (`clinic-pro`) vs. Expired Pro (`Read-Only Mode` blocking writes with `403 READ_ONLY_MODE` while allowing read & data export).

---

### Phase 6 — Module 3: Patient Registration, Directory, 7-Tab Patient Profile, Assignment, Transfer & Release (`WORKFLOW 1` & `WORKFLOW 2`)
- **Spec File:** `tests/e2e/modules/03-patient-directory-profile-assignments.spec.ts`
- **Legacy Refs:** `LEGACY-PAT-01` through `LEGACY-PAT-09`, `INV-LEG-01` through `INV-LEG-05`
- **Test Cases:**
  - `PW-MOD03-01`: Directory search (by name, chart #, phone, email) and tab filtering (`All`, `Assigned` / `My Patients`, `Unassigned`).
  - `PW-MOD03-02`: Patient Registration required-field validation, invalid phone/email rejection, normalized email uniqueness check, and soft-duplicate warning (`first_name + last_name + birth_date`) requiring explicit override reason.
  - `PW-MOD03-03`: Successful patient registration -> atomic chart number (`YYYY-NNNNN`), emerald success banner, raw MySQL `AES-256-GCM` ciphertext verification, initial `Unassigned` status (`No visits`), and persistence after reload (`F5`).
  - `PW-MOD03-04`: Direct assignment of unassigned patient by Staff (`Assign`) and self-assignment by Doctor (`Assign to Me`); verify Doctor attempting to assign an unassigned patient to *another* doctor returns `403` (`INV-LEG-02`).
  - `PW-MOD03-05`: Transfer patient between verified doctors (`Transfer Doctor` modal) -> verify future appointments and today's waiting queue ticket re-sync to new doctor; verify transfer is blocked with `409` when patient is `in_service` (`INV-LEG-03`).
  - `PW-MOD03-06`: Release patient to Unassigned pool (`Release Patient` modal) -> verify mandatory reason (`422` if blank for doctor), verify blocked with `409 ACTIVE_FUTURE_APPOINTMENTS_EXIST` when future appointment exists, cancel future appointment -> release succeeds and writes `patient_release_logs` (`INV-LEG-04`).
  - `PW-MOD03-07`: Master Clinic Activity & Transfer Feed (`All Activity Logs` modal) -> filter by `All Events`, `Services Delivered`, `Transfers & Releases`, `Visits & Notes`, search, and click `Open Record`.
  - `PW-MOD03-08`: 7-Tab Patient Profile Modal (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline & Activity`), conditional `Avail Package` header CTA (`INV-LEG-05`), demographic editing (`Edit`), encrypted Medical Alerts update, `Escape` nested-modal stacking, and 6-viewport responsive check.

---

### Phase 7 — Module 4: Appointment Scheduling, Calendar, Quick View, Confirmation, Rescheduling, Cancellation & No-Show (`WORKFLOW 3`)
- **Spec File:** `tests/e2e/modules/04-appointments-calendar-confirmation.spec.ts`
- **Legacy Refs:** `LEGACY-APT-01` through `LEGACY-APT-04`, `INV-LEG-06` through `INV-LEG-08`
- **Test Cases:**
  - `PW-MOD04-01`: Calendar views (`Month`, `Week`, `Day`, `Agenda`), `Toggle Sidebar`, `Today`/`Previous`/`Next`, doctor & status filters, and mobile `Quick Add (+)` across 6 viewports.
  - `PW-MOD04-02`: Doctor field lock verification (`INV-LEG-06`): `Attending Doctor` locked to self for `doctor` logins, selectable for `staff`/`admin`.
  - `PW-MOD04-03`: Fixed 1-Hour Slot appointment creation (`fixed_one_hour`), async patient search, `Patients Booked on This Day` counter, `Purpose of Visit`, `Appointment Preview`, and persistence after reload.
  - `PW-MOD04-04`: Fixed-slot overlap rejection (`409`), same-day duplicate appointment check (`409` / warning), and off-duty schedule conflict (`409`).
  - `PW-MOD04-05`: Open-Time appointment creation (`open_time`, flexible arrival window) and verification that `Reschedule` is disabled for open-time appointments.
  - `PW-MOD04-06`: Appointment Quick View 2-tab inspection (`Details` + `Billing & Payments` per `INV-LEG-08`) and lifecycle actions: `Confirm`, `Send Reminder` (60s cooldown check), `Reschedule`, `Cancel`, `No-Show`, `More Options` -> `Copy Link`, `Duplicate`, `Check In`, `Start Visit`.
  - `PW-MOD04-07`: Public Patient Confirmation loop (`GET/POST /confirm-appointment?token=...`) -> verify purpose shown with zero private notes, confirm booking, verify single-use token consumption (replay rejected) and expired token rejection.

---

### Phase 8 — Module 5: Reception Dashboard, Scheduled Check-In, Walk-In Intake, Queue Tickets & Public Waiting Display (`WORKFLOW 4`)
- **Spec File:** `tests/e2e/modules/05-reception-checkin-walkin-public-display.spec.ts`
- **Legacy Refs:** `LEGACY-QUE-01`, `LEGACY-QUE-02`, `LEGACY-QUE-04`, `INV-LEG-09`, `INV-LEG-10`
- **Test Cases:**
  - `PW-MOD05-01`: Reception Command Center (`/app/staff/dashboard`) 4 KPI summary counters (`Patients Waiting`, `In Consultation`, `Completed Visits`, `Today's Confirmed`), 7 status filter pills, and `#searchWorkspace`.
  - `PW-MOD05-02`: Check in a scheduled/confirmed appointment (`Check In`) -> verify `appointments.status = 'checked_in'`, `queue_tickets` row created (`waiting`), and counter update.
  - `PW-MOD05-03`: Inline Walk-In Intake (`Select Patient`, `Assign to Primary Doctor` toggle, specific doctor, or unassigned) -> click `+ Add Walk-in` -> verify sequential daily ticket code generation and duplicate active check-in rejection.
  - `PW-MOD05-04`: `Walk-in Added Successfully` modal (`#walkinSuccessModal`) verification: `Queue Number`, `Patient Name`, `Assigned Doctor`, `Check-in Time`, `Print Ticket Slip` (80mm thermal layout), `Public Screen`, and `Done` (verifying `Done` does not double-submit).
  - `PW-MOD05-05`: Unassigned walk-in routing (`Assign` modal -> `PATCH /app/queue/tickets/{ticket}/assign`), waiting ticket reassignment, and waiting ticket cancellation (`Cancel` modal -> `POST /app/queue/tickets/{ticket}/cancel`).
  - `PW-MOD05-06`: Public Waiting TV Display (`/display/{tenantSlug}/{branchSlug}` and `/state` JSON) -> verify live queue updates and **strictly Zero PHI** (zero patient names, initials, chart numbers, or medical data) (`INV-LEG-10`).
  - `PW-MOD05-07`: 6-viewport responsive check on Reception Dashboard and Public Display.

---

### Phase 9 — Module 6: Doctor Command Center (DCC), Call-Next, Chair Session, Claim, Revert & No-Show (`WORKFLOW 5`)
- **Spec File:** `tests/e2e/modules/06-doctor-command-center-chair-session.spec.ts`
- **Legacy Refs:** `LEGACY-QUE-03`, `INV-LEG-11`
- **Test Cases:**
  - `PW-MOD06-01`: Dentist availability status toggles (`Available`, `Idle`, `Break Time`) and persistence across reload.
  - `PW-MOD06-02`: `Next Patient` (`POST /app/queue/call-next`) and specific patient `Call` (`POST /app/queue/tickets/{ticket}/call`) -> verify atomic link across `queue_tickets` (`in_service`), `dentist_chair_sessions` (`occupied`), and `patient_visits` (`open`).
  - `PW-MOD06-03`: Pending Walk-ins `Claim` / `Start` (`POST /app/queue/tickets/{ticket}/accept-walkin`) and floating `+` button (`btn-floating-add-walkin`) opening `Add Walk-In` modal (`Select Patient`, `Assign to Me`, `+ Add Walk-in`).
  - `PW-MOD06-04`: `NOW SERVING` card actions: `Revert` (returns ticket to `waiting` and releases chair to `available`), `No Show` (marks ticket/appointment `no_show` and releases chair), and `Workspace` (navigates directly to `/app/clinical/encounters/{visit_id}`).
  - `PW-MOD06-05`: Today's Appointments table and `Full Modal List →` status-dependent row actions (`Check In`, `View Record`, `Reschedule` -> `Save & Schedule`, `Next Patient`, `Workspace`).
  - `PW-MOD06-06`: Unauthorized access check (`staff` and unverified doctor blocked with `403`), empty queue handling, and 6-viewport responsive check.

---

### Phase 10 — Module 7: Clinical Encounter Workspace, SOAP Notes, Odontogram, Digital Index Card, Attachments & Clinical Locks (`WORKFLOW 6` & `WORKFLOW 7`)
- **Spec File:** `tests/e2e/modules/07-clinical-encounter-soap-odontogram-ledger-attachments.spec.ts`
- **Legacy Refs:** `LEGACY-CLN-01` through `LEGACY-CLN-05`, `INV-LEG-12` through `INV-LEG-14`, `INV-LEG-20`
- **Test Cases:**
  - `PW-MOD07-01`: Clinical Workspace shell (`/app/clinical/encounters/{visit}`): `Patient Information` header, 4 `Visit Summary` financial KPIs (`Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`), and 8 sticky toolbar buttons (`+ Add Row`, `Save`, `Docs`, `Notes`, `Revert`, `No Show`, `Complete`, `Close`).
  - `PW-MOD07-02`: SOAP Notes authoring, 4 Quick Tags (`+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`), `Save` & `Autosaved` persistence, optimistic version locking (`409` on stale version), clinical sign & lock (`is_locked = true`), post-lock edit rejection (`422`), and immutable amendment creation (`clinical_note_amendments`) with required reason.
  - `PW-MOD07-03`: Interactive Odontogram: FDI Adult 32 (`11–48`) and Pediatric Deciduous 20 (`51–85`) dentition toggle, tooth & 5-surface condition saving, condition clearing, condition history, and persistence across reload (`F5`).
  - `PW-MOD07-04`: Digital Index Card (Treatment Ledger): `+ Add Row`, 11 canonical columns (`Tdy`, `Date`, `Treatment Procedure`, `Tooth`, `Fee`, `Disc`, `Total`, `Paid`, `Bal`, `Status`, `Act`), procedure catalog autocomplete, package discount badge, row save, KPI recalculation, and `Treatment Audit History` modal (`ledger_edit_logs`).
  - `PW-MOD07-05` **(Critical Staff Payment-Only Restriction Test — `INV-LEG-13`):** Verify `staff` with `billing.process_payment` can update `paid_amount` only (`200`), and is blocked with `403 UNAUTHORIZED_CLINICAL_MODIFICATION` when attempting to add/remove rows or alter `finding`, `tooth_number`, `fee`, or `discount_amount`.
  - `PW-MOD07-06`: Ledger financial & clinical locks: overpayment rejection (`paid_amount > net_fee` -> `422 OVERPAYMENT_NOT_ALLOWED`), completed-row lock (`422 COMPLETED_ROW_LOCKED` without `edit_reason`), and `Close` button dirty-state unsaved-changes confirmation guard (`INV-LEG-12`).
  - `PW-MOD07-07` **(5-Attachment Limit Test — `INV-LEG-14`):** Upload 5 valid clinical images (`0/5` -> `5/5`), attempt a 6th upload and verify `422` rejection (`"Maximum 5 attachments per visit"`), verify completed-visit upload lock (`403`), and verify persistence in `Docs` modal and Patient Profile `Documents` tab.
  - `PW-MOD07-08`: 6-viewport responsive check (including single-row horizontal tab scrolling per `INV-LEG-20`).

---

### Phase 11 — Module 8: Visit Completion, Billing Hub, Clinic Packages, Installments, POS Payments, Receipts, Refunds & Voids (`WORKFLOW 8`)
- **Spec File:** `tests/e2e/modules/08-visit-completion-billing-packages-pos-receipts.spec.ts`
- **Legacy Refs:** `LEGACY-BIL-01` through `LEGACY-BIL-03`, `INV-LEG-15` through `INV-LEG-18`, Financial Incident Tests A–J
- **Test Cases:**
  - `PW-MOD08-01` **(Complete Visit Zero-Payment Safety — `INV-20261124-0001` Proof):** Open `CompleteVisitModal` (`#cwCompleteVisitModal`) on a visit with treatment charges and/or an active installment package -> verify both payment checkboxes are **unchecked by default** and payment inputs are **empty by default** -> select Follow-Up Decision and complete visit without checking payment -> verify `0` `payment_transactions` created, `amount_paid = ₱0.00`, `payment_status = 'unpaid'`, `show_receipt = false`, chair released (`available`), queue ticket `done`, appointment `completed`, and original forensic evidence (`invoices.id = 5`) untouched.
  - `PW-MOD08-02`: Clinic Packages Catalog (`/app/billing/packages`): `Create Package` -> `Save Package`, case-insensitive duplicate name rejection, `Date Created & Creator` column, `Edit` before enrollment, `Archive`, and contractual price edit lock (`applied_cannot_edit`) once an active enrollment exists (`INV-LEG-16`).
  - `PW-MOD08-03`: Patient Package Enrollment & Installments: `Avail Package Now` -> `Enroll Patient`, verify `Avail Package` header CTA hides (`INV-LEG-05`), block duplicate active enrollment unless explicit replacement with reason is used, record installment payments (`Pay` -> `Record Payment`), verify `remaining_balance` decreases, `amount_paid` increases, `Package Payment History` updates, formal invoice + `PaymentTransaction` link is created, and package transitions to `COMPLETED` only when `remaining_balance == 0`.
  - `PW-MOD08-04`: Billing Hub (`/app/billing`): KPI totals, `Invoice Status` filters (`All`, `Unpaid`, `Paid`, `Void`), `Billing Source` filters (`All Sources`, `Clinical`, `Package`), date filters, and formula-safe CSV export.
  - `PW-MOD08-05`: Formal Invoice & Multi-Tender POS Payments (`/app/billing/invoices/{id}`): Unpaid invoice displays `UNPAID` (`₱0.00` paid); partial payment (`₱10.00` of `₱30.00`) transitions to `PARTIALLY PAID` (`partial`, `₱20.00` balance); duplicate reference/idempotency/15s retry and overpayment (`> balance_due`) rejected with `422`; remaining payment (`₱20.00`) transitions to `PAID` (`₱30.00` paid, `₱0.00` balance); `Print Receipt` and `Email Receipt` verified read-only.
  - `PW-MOD08-06`: Refund & Void (`POST /app/billing/invoices/{id}/void`): non-admin `staff` blocked with `403`; `admin`/`org_owner` blocked if reason is blank; valid void with reason marks invoice `VOIDED`, records immutable `void`/`refund` `PaymentTransaction`, resets linked `VisitTreatmentLedger` `paid_amount` to `0.00`, and restores linked `PatientPackage` `remaining_balance` and `ACTIVE` status.
  - `PW-MOD08-07`: 6-viewport responsive check on Billing Hub, Packages Catalog, and Invoice/Receipt view.

---

### Phase 12 — Module 9: Follow-Up Center, Notifications, Availability Portal & Delivery Audit (`WORKFLOW 9`)
- **Spec File:** `tests/e2e/modules/09-followup-center-notifications-availability.spec.ts`
- **Legacy Refs:** `LEGACY-FUP-01`, `LEGACY-FUP-02`, `INV-LEG-19`
- **Test Cases:**
  - `PW-MOD09-01`: All 6 canonical Follow-Up queues (`All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, `Ready to Schedule`) and filter toolbar (`Date`, `Schedule Status`, `Email Status`, `Search Patient`, `Doctor`, `Apply`, `Reset`).
  - `PW-MOD09-02`: Queue-specific row actions: `Confirm`, `Send`, `Remind` (`Send Reminder`), `Reschedule`, `Cancel`, `Patient Record` (`/app/patients?patient_id={id}`), and `View Billing` (`/app/patients?patient_id={id}&tab=billing`).
  - `PW-MOD09-03`: Public Patient Availability Self-Service Portal (`GET/POST /portal/availability/{token}`) -> patient submits preferred dates -> staff opens `Ready to Schedule` tab -> clicks `Review Availability` -> clicks `Schedule Appointment` -> transitions to confirmed appointment.
  - `PW-MOD09-04`: `Bulk Resend Confirmation Emails` (`POST /app/follow-ups/bulk-resend`) with `confirm_bulk`, 60-second cooldown duplicate suppression, missing-email skip accounting, and `notification_deliveries` audit state verification.
  - `PW-MOD09-05`: Doctor-scoped patient visibility (doctor sees only own assigned/treated patients), branch isolation, and 6-viewport responsive check.

---

### Phase 13 — Module 10: New DENTRA Admin Features & Platform Operations (Tested Separately)
- **Spec File:** `tests/e2e/modules/10-new-admin-workforce-branches-settings-platform.spec.ts`
- **Test Cases:**
  - `PW-MOD10-01`: Admin Dashboard (`/app/admin`), Unified Workforce Directory (`/app/admin/workforce`), Staff Management, Invitations (same-row search & filter; mobile `All`/`Pending`/`More` preference sheet; desktop `All`/`Pending`/`Accepted`/`Revoked`/`Expired` buttons), Invitation Acceptance, and Member Capabilities drawer (`Profile` button + `...` menu with `Configure Shifts / Schedule` and `Doctor Credentials & Verification`).
  - `PW-MOD10-02`: Dentist Credential Management, Verification/Rejection/Revocation, Dentist Schedules, Staff Matrix (`/app/admin/staff-matrix`), and Roles & Permissions 1-page landscape PDF guide (`Download Role Guide PDF`).
  - `PW-MOD10-03`: Branch Management (`/app/admin/branches`), Clinic Preferences & Branding (`/app/admin/preferences`), and Unified Packages & Service Catalog (`/app/admin/packages-services`).
  - `PW-MOD10-04`: Management Reports (`/app/admin/reports`), Data Portability Exports (`/app/admin/exports` with SHA-256 checksum verification), and Security Audit Logs (`/app/audit-logs`).
  - `PW-MOD10-05`: Platform Operator Control Center (`/app/platform*`) verifying Satellite Pairing console and strict Zero-PHI boundary (`403` on clinical/patient routes).
  - `PW-MOD10-06`: Post-Admin Regression Check confirming that after all Admin operations, Staff and Doctor roles still execute their legacy workflows without interference.

---

### Phase 14 — Module 11: Complete End-to-End Legacy Clinic Journey & Xoftware X Integration (`WORKFLOWS 1–9` + `INTEGRATION FLOWS A–G`)
- **Spec File:** `tests/e2e/modules/11-complete-legacy-clinic-e2e-journey.spec.ts`
- **Test Cases:**
  - `PW-MOD11-01`: Full 30-step connected clinic journey on an isolated synthetic clinic and patient from Xoftware X authentication & context confirmation -> Patient Registration -> Dentist Assignment -> Fixed/Open-Time Appointment -> Patient Confirmation -> Reception Arrival & Check-In -> Thermal Ticket & Zero-PHI Public Display -> DCC Call Next & Chair Session -> Clinical Encounter -> SOAP Notes Sign/Lock & Amendment -> Adult/Pediatric Odontogram -> Digital Index Card Procedure Authoring & Staff Payment-Only Guard -> 5-Image Attachment Cap -> Complete Visit (Zero Auto-Payment) -> Billing Invoice -> Partial & Full POS Payment -> Official Receipt -> Follow-Up Scheduling & Reminder Audit -> Patient Timeline & Security Audit attribution.

---

## 3. Command Reference for Sequential Execution

To run a single module's Playwright suite inside the existing Docker test runner with trace and screenshot capture:

```bash
docker run --rm --network host \
  -e PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 \
  -e PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
  -v /home/zendrick/projects/Clinic:/app -w /app \
  flexzone-chromium:test \
  npx playwright test tests/e2e/modules/<module-spec-file>.spec.ts --trace=retain-on-failure
```
