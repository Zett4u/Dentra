# DENTRA V2 — Operator Evidence, Environment Verification & Defect Log

**Strictly Evidence-Grounded Log:** Only directly observed repository states, CLI checks, HTTP/DB responses, test executions, and browser observations are recorded here.

---

## 1. Baseline Repository & Environment Snapshot (Observed 2026-11-09)

- **Repository:** `/home/zendrick/projects/Clinic`
- **Git Branch & HEAD:** `staging` at commit `842c88d8b948cfbb204cbb40c3167fcf961d1ea5` (`origin/staging`), with pre-existing P0 uncommitted triage/test edits preserved in working tree.
- **Reported Prior Claim Reconciliation:** Owner directive flagged SHA disagreement (`842c88d` vs `3af4b22`). Direct `git log -n 5` shows `3af4b22` (`test(e2e): finalize live acceptance suite...`) is the parent commit of `842c88d` (`docs(triage): add comprehensive DENTRA P0 live staging bug triage report`). Live staging deployed SHA/digest remains **UNVERIFIED_DIRECTLY** on VPS due to SSH key/auth boundary recorded below.
- **Docker Local Health (`http://127.0.0.1:8000/health`):** Observed HTTP `200` (`environment: local`, `database: ok`, `migrations: ok`, `cache_queue: ok`, `central_integration.enabled: false`).
  - **Local Env Caveat Observed:** `dentra-web` `.env` points to `DB_DATABASE=clinic_v2_testing`, which is the same MySQL schema targeted by `phpunit.xml`. Running PHPUnit (`RefreshDatabase`) clears `clinic_v2_testing`; local interactive browser verification requires running `DevHarnessSeeder` cleanly after PHPUnit runs.
  - **Mailer Config Observed (`local` `.env`):** `MAIL_MAILER=smtp`, `MAIL_HOST=mail5009.site4now.net`, `MAIL_PORT=465` (`info@xoftwarex.com`). Never send real/uncontrolled patient emails in tests; test delivery mechanics strictly with safe synthetic/controlled addresses or mock/isolated assertions as permitted.
- **Live Staging Health (`https://clinicstaging.xoftwarex.com/health`):** Observed HTTP `200` (`environment: staging`, `database: ok`, `migrations: ok`, `cache_queue: ok`, `central_integration.enabled: true`).
- **Known Blocker — Infrastructure Backup / SSH:** Prior backup verification reported failed SSH authentication against VPS. Production deployment and live legacy data import remain `BLOCKED` pending verified backup/rollback proof.

---

## 2. Direct Code-Inspection Defects Logged Before Slice Fixes

| Defect ID | Severity | Slice | Observed File & Line | Concrete Defect Description | Resolution Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-S1-01** | P0 | Slice 1 | `RegistryShell.tsx:698`, `ResolveBranchContext.php`, `FrontendFoundationController.php` | Hardcoded `"Dr. Assigned ({branchName})"` instead of real doctor assignment; unordered default branch query picked `bgc-satellite` before `mnl-main` | **Resolved locally & E2E verified (`2026-11-09`)** |
| **DEF-S1-02** | P0 | Slice 1 | `RegistryShell.tsx:793-815`, `routes/web.php`, `PatientDoctorAssignmentService.php` | `Transfer` and `Release` buttons were permanently `disabled` stubs; `patient_doctor_assignments` and `patient_release_logs` tables/actions missing in V2 | **Resolved locally & E2E verified (`2026-11-09`)** |
| **DEF-S1-03** | P1 | Slice 1 | `PatientDirectoryService.php`, `RegistryShell.tsx` | Missing `All`/`Assigned`/`My Patients`/`Unassigned` tabs, Visits/Last Visit columns, and `All Activity Logs` global feed | **Resolved locally & E2E verified (`2026-11-09`)** |
| **DEF-S1-04** | P1 | Slice 1 | `PatientProfileService.php:318-319`, `RegistryShell.tsx` | Profile modal had only 4 tabs, internal sprint text, hardcoded `null` medical alerts, `clinical_records.read_limited` badge, and `z-50` modal clipping behind sticky `<header z-[1020]>` | **Resolved locally & E2E verified (`2026-11-09`)** (`z-[1100]` overlay + 7 tabs + encrypted alerts) |
| **DEF-S2-01** | P1 | Slice 2 | `AppointmentCalendarController.php:105` | Patient selector query hard-capped at `limit(100)` | **Resolved locally & E2E verified (`2026-11-09`)** (added async search `GET /app/calendar/patients?q=`) |
| **DEF-S2-02** | P1 | Slice 2 | `AppointmentQuickView.tsx` | Missing `Billing & Payments` tab, `Send Reminder`, `Copy Link`, `Duplicate`, `Check In`, `Start Visit` | **Resolved locally & E2E verified (`2026-11-09`)** (full 2-tab Quick View + billing summary + lifecycle controls) |
| **DEF-S3-01** | P0 | Slice 3 | `DCC/CommandCenter.tsx:1266`, `QueueTicketController.php` | Missing `revert` and `noShow` endpoints; `"Sprint S1-09"` modal / `visit_id \|\| 1` fallback | **Resolved locally & E2E verified (`2026-11-09`)** (added `RevertQueueTicketAction`, `MarkQueueNoShowAction`, `QueueTicketController::revert/noShow`, removed fake placeholder modal) |
| **DEF-S3-02** | P0 | Slice 3 | `DoctorCommandCenterController.php` | Role check inspects global `$user->role` instead of active `TenantMembership` role | **Resolved locally & E2E verified (`2026-11-09`)** (switched to `$tenantContext->getRole() ?: $user->role`) |
| **DEF-S4-01** | P0 (Security) | Slice 4 | `ClinicalLedgerController.php` | `save()` lacks `$this->assertClinicalWriteAllowed($tenantId)` read-only / subscription guard; missing staff payment-only lock, `TDY`, completed-row lock | **Resolved locally & E2E verified (`2026-11-09`)** (added subscription check, TDY column/checkbox, staff payment-only protection, completed-row locking, and immutable audit logs) |
| **DEF-S4-02** | P1 | Slice 4 | `ClinicalAttachmentController.php:182` | Uses `$actor->role !== 'admin'` instead of membership role check | **Resolved locally & E2E verified (`2026-11-09`)** (switched to tenant membership role check with `in_array($actorRole, ['org_owner', 'admin'])`) |
| **DEF-S5-01** | P0 (Read-Only) | Slice 5 | `PatientPackageTab.tsx:405-414` | Empty-state `+ Enroll Patient in Package` CTA ignores `isReadOnly` | **Resolved locally & E2E verified (`2026-11-09`)** |
| **DEF-S6-01** | P0 (Isolation) | Slice 6 | `FollowUpCenterController.php:58,77,82,330` | Uses `$user->role` instead of membership role and omits full branch scoping | **Resolved locally & E2E verified (`2026-11-09`)** (`resolveAuthorizedRole()` + branch scoping on `NotificationDelivery` + `bulkResendPendingConfirmations`) |
| **DEF-S7-01** | P0 | Slice 7 | `LegacyMigrationService.php`, `MigrateLegacyClinicDataCommand.php` | `sampleLegacyDataset()` is a hardcoded mock 2-patient array instead of parsing real `clinic_db.sql` | **Resolved locally & SQL rehearsal verified (`2026-11-09`)** (streaming 65-table `LegacySqlDumpParser`, fail-closed CLI, `legacy_id_crosswalks`, SHA-256 attachment copy, `--rollback --batch`, sanitized real-dump rehearsal verified; live staging/prod cutover blocked on VPS SSH backup proof) |

---

## 3. Baseline Test Observations (Local Container)

- **2026-11-09 (Before edits):** Ran `docker exec -i dentra-web php artisan test tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php tests/Feature/Clinical/ClinicalEncounterParityTest.php tests/Feature/Clinical/OdontogramTest.php --stop-on-failure` -> **26 passed (121 assertions)** in `59.91s`. Treated purely as regression baseline — NOT proof of real-world workflow completion.

---

## 4. Slice Acceptance Evidence Log

### Slice 1 — Patient Identity, Doctor Ownership, 7-Tab Record & Master Activity Feed *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T09:25+08:00` on `staging` working tree above commit `842c88dd570c5076e732e0af965430376c4826ad`.
- **Browser Acceptance (`tests/e2e/slice1_full_parity_local.spec.ts`):** **1 passed (24.7s)** in headless Chromium (`1440x900`), zero console/page errors, zero HTTP 500s:
  1. `dev.staff` registered synthetic patient `SliceOne93812, Carmela Lim` (`2026-00004`), observed in `Unassigned` tab, assigned to Dr. Elena Santos.
  2. Inspected all 7 tabs (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline & Activity`), edited phone/address, reloaded & confirmed MySQL persistence.
  3. Created future appointment + walk-in queue ticket for Dr. Santos, transferred patient via UI to Dr. Marco Reyes -> MySQL check verified old assignment closed (`is_active=false`), new active assignment, `appointments.dentist_user_id` synced + `appointment_status_histories` (`reason_code=doctor_transfer`), `queue_tickets.dentist_user_id` synced + `queue_assignment_logs` created.
  4. Opened Master Activity Feed (`All Activity Logs`), filtered `Transfers & Releases`, clicked `Open Record`.
  5. Signed in as `dev.doctor`, opened `My Patients`, updated encrypted Allergies/Medical Alerts -> reload persisted decryption; raw DB audit verified `allergies_ciphertext`/`medical_alerts_ciphertext` encrypted (zero plaintext) and `SecurityAuditEvent` PHI-free.
  6. Verified Release blocked `409 ACTIVE_FUTURE_APPOINTMENTS_EXIST` while future appointment active -> cancelled appointment via lifecycle endpoint -> Release succeeded, returning patient to `Unassigned` with `patient_release_logs` row.
  7. Switched via top-bar menu to Expired Read-Only Clinic (`dentra-expired-readonly`), viewed historical patient `RO-2026-0001` across 7 tabs with disabled `Add Patient` / hidden mutation controls and `403` enforced server-side on `POST /assign-doctor` and `PATCH /medical-alerts`.
  8. Visual screenshots inspected (`after_slice1_master_activity_feed.png`, `after_slice1_7tab_profile_alerts.png`, `after_slice1_expired_readonly_profile.png`) — modals cleanly centered above header (`z-[1100]`) with no raw `clinical_records.read_limited` UI badge.
- **Automated Regression Verification:**
  - `node ./node_modules/.bin/vitest run resources/js/__tests__/FrontendFoundation.test.tsx`: **13 passed**.
  - `docker exec -i dentra-web php artisan test tests/Feature/BranchIsolationTest.php tests/Feature/Patient/PatientDoctorAssignmentAndActivityTest.php tests/Feature/Patient/PatientDirectoryTest.php`: **29 passed (275 assertions)** in `28.25s`, followed by `DevHarnessSeeder` + `ProcedureTemplateSeeder`.

---

### Slice 2 — Calendar & Appointment Scheduling Parity (`LEGACY-APT-01..04`) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T10:06+08:00` on `staging` working tree.
- **Backend Migrations & Models Added:**
  - `database/migrations/2026_11_09_100000_add_purpose_to_appointments_table.php` (applied cleanly).
  - Models & Actions updated with `purpose` field + `visits()` relation + doctor assignment check + chief-complaint inheritance: `Appointment.php`, `StoreAppointmentRequest.php`, `RescheduleAppointmentRequest.php`, `CreateAppointmentAction.php`, `CreateOpenTimeAppointmentAction.php`, `RescheduleAppointmentAction.php`, `InitializeClinicalEncounterAction.php`, `CallQueuePatientAction.php`, `PatientAppointmentConfirmationController.php`.
  - Added routes & controller endpoints: `GET /app/calendar/patients?q=`, `GET /app/calendar/day-count`, `GET /app/appointments/{appointment}/billing-summary`, `POST /app/appointments/{appointment}/start-visit`, and `POST /app/appointments/{id}/remind`.
- **Browser Acceptance (`tests/e2e/slice2_calendar_parity_local.spec.ts`):** **3 passed (37.8s)** in headless Chromium, zero uncaught page errors, zero HTTP 500s:
  1. **Clinic A Staff Workflow:**
     - Created fixed appointment with async patient search (`/app/calendar/patients?q=S2-1001`), Purpose of Visit (`Root Canal Therapy`), live Day Volume badge (`/app/calendar/day-count`), and `requires_confirmation` enabled.
     - Extracted raw token from queued payload, visited public confirmation URL `/confirm-appointment?token=...`, verified purpose rendered on confirmation page without raw notes leak, clicked Confirm -> received "Booking Confirmed!" and confirmed status in DB & calendar.
     - Opened Quick View drawer: verified 60s cooldown refusal on immediate `Send Reminder`, aged throttle rows in local DB -> second click queued reminder (`notification_deliveries` recorded `appointment.reminder`).
     - Tested `Check In`: verified `queue_tickets` created in DB, status moved to `checked_in`.
     - Tested `Billing & Payments` tab on billed completed appointment: verified lazy fetch `GET /app/appointments/{id}/billing-summary`, active invoice summary (₱12,500 charges, ₱5,000 paid, ₱7,500 balance due, ₱7,500 patient total balance), linked invoice table (INV-S2-9101), voided invoice excluded.
     - Tested `Duplicate`: prefilled modal, confirmed same-day duplicate warning (`sameDayPatientWarning`), booked Open-Time appointment for next day.
     - Tested `Reschedule`: verified open-time appointments disable Reschedule CTA with tooltip and return server 422; rescheduled fixed appointment to new date/time with purpose persistence; cancelled via modal.
     - Tested Mobile Viewport (`390x844`): opened `#mobileMonthPickerDrawer`, drilled into Day view, clicked mobile day card, inspected Quick View drawer -> verified `width <= 390px`, `height <= 844px`, `z-index >= 1100` (zero overflow, overlays sidebar cleanly).
  2. **Doctor Role Lock & Start Visit:**
     - Signed in as `dev.doctor`: verified dentist dropdown locked to authenticated doctor with "Locked to Self" badge.
     - Started clinical visit via `btnQuickViewStartVisit`: appointment transitioned to `seated`, `patient_visits` row opened with `chief_complaint` seeded from appointment purpose, redirected cleanly to `/app/clinical/encounters/{visitId}`.
  3. **Subscription Boundaries (Expired Clinic B & Starter Clinic C):**
     - Switched to Expired Clinic B: read-only banner visible, create CTAs hidden, direct `POST /app/appointments` returns 403, historical `Billing & Payments` tab still readable without errors.
     - Switched to Starter Clinic C: `Check In` CTA hidden, `Billing & Payments` tab returns clean HTTP 200 with `can_view_billing: false` and plan upgrade prompt (zero 403 console/network noise).
  4. **Visual Evidence Artifacts:**
     - `after_slice2_quickview_tabs.png`: 2-tab slide-over drawer showing Visit Details & Billing & Payments with invoice list and financial totals.
     - `after_slice2_mobile_quickview.png`: 390px viewport Day view and drawer rendering without clipping.
- **Automated Regression Verification:**
  - `node ./node_modules/.bin/vitest run resources/js/__tests__/AppointmentCalendar.test.tsx`: **15 passed (15)** in `3.24s`.
  - `docker exec -i dentra-web php artisan test tests/Feature/Appointment/`: **127 passed (497 assertions)** in `53.23s`.
  - Restored clean local runtime data: `php artisan migrate --force && php artisan db:seed --class=DevHarnessSeeder`.

---

### Slice 3 — Staff Reception, Walk-In Intake, Doctor DCC & Mobile (`LEGACY-QUE-01..04`) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T16:33+08:00` on `staging` working tree.
- **Backend Actions & Controller Endpoints Added:**
  - `app/Domains/Queue/Actions/RevertQueueTicketAction.php`: Atomically reverts a seated/in-progress ticket back to `waiting`, sets appointment back to `checked_in`, marks `patient_visits` as `cancelled`, releases chair in `dentist_chair_sessions`, and blocks revert if an invoice was already issued for the visit.
  - `app/Domains/Queue/Actions/MarkQueueNoShowAction.php`: Atomically marks a called ticket as `cancelled` with `reason=no_show`, updates appointment status to `no_show`, cancels visit, and releases chair session.
  - `app/Http/Controllers/Web/QueueTicketController.php`: Added `revert()` and `noShow()` endpoints with tenant & branch authorization checks and domain validation error handling.
  - `app/Http/Controllers/Web/DoctorCommandCenterController.php`: Updated role checks to inspect active tenant membership role (`$tenantContext->getRole() ?: $user->role`), ensuring multi-tenant role switching respects tenant context.
  - `app/Domains/Queue/Actions/ClaimNextQueuePatientAction.php`: Inherits chief complaint from linked appointment `purpose`, assigns chair session, and emits calendar synchronization events.
- **Frontend DCC Enhancements (`resources/js/Pages/DCC/CommandCenter.tsx`):**
  - Removed sprint placeholder modal text ("Sprint S1-09") and eliminated hardcoded fallback `currentPatient?.visit_id || 1`.
  - Added working action handlers and buttons: `Workspace` (`data-testid="btnDccWorkspace"`), `Revert` (`data-testid="btnDccRevert"`), `No Show` (`data-testid="btnDccNoShow"`), and `Call Next` (`data-testid="btnDccCallNext"`).
  - Walk-In Intake in `Staff/Dashboard.tsx` equipped with `data-testid="walkin-patient-select"` and `data-testid="btnSubmitWalkIn"`.
- **Browser Acceptance (`tests/e2e/slice3_queue_reception_dcc_local.spec.ts`):** **1 passed (22.0s)** in headless Chromium (`1440x900` + `390x844`), zero uncaught page errors, zero HTTP 500s:
  1. **Reception Check-in & Waiting Queue:**
     - Signed in as Receptionist (`dev.staff`), checked in confirmed patient Rodrigo Duterte -> appointment updated to `checked_in`, queue ticket created (`waiting`), displayed in waiting queue.
  2. **Walk-In Intake & Thermal Receipt Slip:**
     - Admitted walk-in patient Leni Robredo -> generated sequential ticket code (`WI-20261109-002`), rendered high-contrast 80mm thermal receipt slip preview modal with ticket number, position #2, patient name, and attending doctor.
  3. **Doctor Command Center (DCC) Operations:**
     - Signed in as Doctor (`dev.doctor`) -> navigated directly to `/app/dcc`.
     - Toggled availability status: `Break Time` (status 200, persisted) -> `Available` (status 200, persisted).
     - Clicked `Call Next` -> advanced Rodrigo Duterte from waiting queue to `NOW SERVING` in chair 1, opened `patient_visits` row with inherited purpose (`Crown & Bridge Assessment`).
     - Verified `Workspace` button links directly to `/app/clinical/encounters/{visit_id}`.
     - Clicked `Revert` -> ticket returned to waiting line, chair released back to `available`, visit cancelled, UI returned to "No Active Patient in Consultation".
  4. **Mobile Responsive Viewport (`390x844`):**
     - Scaled viewport to mobile iPhone 13/14 Pro (`390x844`): verified DCC hero card, live queue status, appointments list, and Call Next buttons render without horizontal overflow or overlapping layout.
  5. **Subscription Boundary (Expired Clinic B):**
     - Switched to Expired Clinic B: verified read-only banner displayed, write mutations blocked.
  6. **Visual Evidence Artifacts Saved to Artifact Directory:**
     - `s3-01-reception-dashboard.png`: Staff Reception dashboard with live check-in and waiting queue.
     - `s3-02-reception-thermal-slip.png`: 80mm printable thermal slip modal with queue number and position.
     - `s3-03-dcc-now-serving.png`: DCC with patient actively seated in operatory chair.
     - `s3-04-dcc-reverted-queue.png`: DCC after revert action with released chair and restored waiting line.
     - `s3-05-dcc-mobile-390.png`: Mobile 390x844 responsive layout of Doctor Command Center.
     - `s3-06-clinicb-readonly-dcc.png`: Expired Clinic B read-only banner and write-gated controls.
- **Automated Regression Verification:**
  - `docker exec -i dentra-web php artisan test tests/Feature/Queue/`: **43 passed (279 assertions)** in `49.51s`.
  - Restored clean local runtime data: `php artisan migrate --force && php artisan db:seed --class=DevHarnessSeeder`.

---

### Slice 4 — Clinical Workspace, SOAP Notes, Digital Index Card & Attachments (`LEGACY-CLN-01..05`) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T17:37+08:00` on `staging` working tree.
- **Backend Implementations & Security Protections Added:**
  - **Database Migration:** Added `tdy` boolean column (default false) to `visit_treatment_ledgers` (`2026_11_09_120000_add_tdy_to_visit_treatment_ledgers_table.php`).
  - **Clinical Security & Gating (`DEF-S4-01`, `DEF-S4-02`):**
    - Enforced subscription operational-write verification via `assertClinicalWriteAllowed($tenantId)` across `ClinicalLedgerController`, `ClinicalAttachmentController`, and `ClinicalOdontogramController`. Expired Clinic B writes are rejected with 403 `READ_ONLY_MODE`.
    - Enforced tenant and branch boundary isolation on ledger, attachments, and odontogram. Cross-tenant and cross-branch requests abort with 403 / 404.
    - Implemented staff payment-only protection: staff accounts without verified clinical privileges are permitted only to update `paid_amount` on existing rows; adding rows, removing rows, or editing procedures/fees aborts with 403 `UNAUTHORIZED_CLINICAL_MODIFICATION`.
    - Enforced completed-row locking: rows with status `completed` or `locked` cannot be altered without an explicit `edit_reason`.
    - Implemented immutable `LedgerEditLog` diff logging for post-completion ledger modifications.
    - Updated `ClinicalAttachmentController` to check active tenant membership role (`in_array($actorRole, ['org_owner', 'admin'])`).
    - Updated `CompleteClinicalEncounterAction` to release chair session in `dentist_chair_sessions` atomically upon visit completion.
- **Frontend Workspace & DCC Parity:**
  - `Workspace.tsx`: Added 4 financial KPIs summary strip (`#dccSummaryStrip`, `data-testid="dcc-summary-strip"`: `Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`).
  - `Workspace.tsx`: Added 8-button sticky action toolbar (`#dccStickyToolbar`, `data-testid="dcc-sticky-toolbar"`: `Add Row`, `Save`, `Docs`, `Notes & History`, `Revert`, `No Show`, `Complete`, `Close`).
  - `TreatmentLedger.tsx`: Added `Tdy` checkbox column header (`data-testid="col-header-tdy"`), row checkbox (`data-testid="row-tdy-${index}"`), default true for new rows, and completed-row lock disabling.
  - `VisitAttachments.tsx`: Added test IDs (`cw-attachment-file-input`, `cw-upload-attachment-btn`, `cw-attachment-thumb-0`), private streaming endpoints, and 5-image cap badge.
  - `CompleteVisitModal.tsx`: Fixed encounter completion flow, follow-up scheduling, receipt modal generation (`#cwReceiptModal`), and auto-routing back to DCC.
- **PHPUnit Feature Acceptance (`tests/Feature/Clinical/Slice4ClinicalWorkspaceParityTest.php`):**
  - **9 passed (61 assertions)** in `40.81s`:
    1. `test_doctor_can_save_treatment_ledger_with_tdy_flag_and_calculates_totals`: PASSED.
    2. `test_completed_treatment_row_is_locked_against_unauthorized_alteration`: PASSED.
    3. `test_staff_payment_only_restriction_blocks_altering_clinical_findings_or_fees`: PASSED.
    4. `test_expired_subscription_blocks_clinical_ledger_attachments_and_odontogram_writes`: PASSED.
    5. `test_cross_tenant_and_cross_branch_clinical_isolation`: PASSED.
    6. `test_clinical_attachments_enforces_five_file_limit_and_authorized_deletion`: PASSED.
    7. `test_soap_notes_autosave_locking_and_post_completion_amendments`: PASSED.
    8. `test_odontogram_permanent_and_pediatric_condition_recording_and_clearing`: PASSED.
    9. `test_visit_completion_releases_chair_and_generates_invoice_and_creates_followup`: PASSED.
- **Browser Acceptance (`tests/e2e/slice4_clinical_workspace_local.spec.ts`):** **1 passed (27.2s)** in headless Chromium (`1440x900` + `390x844`), zero uncaught page errors, zero HTTP 500s:
  1. Doctor logged in, verified seated patient Antonio Luna from DCC now-serving.
  2. Opened `/app/clinical/encounters/{visit}`, verified 4 financial KPIs and sticky action toolbar.
  3. Added procedure row with `Tdy` checkbox checked, fee ₱2,500, saved ledger -> KPI updated to ₱2,500.
  4. Added SOAP notes via Quick Tags and saved -> persisted cleanly.
  5. Uploaded clinical test image -> verified thumbnail rendered and 1 / 5 badge displayed.
  6. Tested Odontogram dentition mode switch (Pediatric 51–85 / Permanent 11–48), selected tooth 16, marked condition Caries -> saved condition.
  7. Reloaded page -> verified persistent SOAP notes, ledger rows with `Tdy`, financial totals, and attachments.
  8. Clicked Complete Visit -> scheduled follow-up, completed encounter -> verified chair session released, invoice generated, and official receipt modal rendered.
  9. Tested mobile responsive layout on 390x844 (iPhone 12/13/14).
  10. Tested Expired Clinic B encounter -> verified read-only banner rendered and write operations disabled.
- **Visual Evidence Artifacts Saved to Artifact Directory:**
  - `s4-01-clinical-workspace-shell.png`: Clinical Workspace header, 4 financial KPIs, and sticky toolbar.
  - `s4-02-treatment-ledger.png`: Digital Index Card treatment ledger with TDY checkbox and procedure fees.
  - `s4-03-soap-notes.png`: SOAP notes editor with Quick Tags and formatted clinical text.
  - `s4-04-clinical-attachments.png`: Clinical attachments section with uploaded thumbnail and 1/5 photo badge.
  - `s4-05-odontogram.png`: Interactive Odontogram with tooth 16 condition marked.
  - `s4-06-visit-completed-receipt.png`: Official receipt modal generated after encounter completion.
  - `s4-07-clinical-workspace-mobile.png`: Mobile 390x844 responsive layout of Clinical Workspace.
  - `s4-08-clinicb-readonly-workspace.png`: Expired Clinic B read-only banner and write-gated controls.
- **Clean Database Restoration:**
  - Executed `php artisan migrate --force && php artisan db:seed --class=DevHarnessSeeder`.

---

### Master Continuation — Financial Stabilization, 20-Step Integrated Patient Journey & Slice 6 Follow-Up Center Parity (`LEGACY-FUP-01..02`) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T19:21+08:00` on `staging` working tree.
- **Phase 1 Financial Stabilization:**
  - **Active Package Replacement Guard (`EnrollPatientPackageAction.php`, `PatientPackageController.php`):** Enrolling a patient who already holds an `ACTIVE` package now throws `422 ValidationException` unless `replace_active: true` and a required `replacement_reason` are explicitly provided, logging `billing.patient_package.replaced` to `security_audit_events`.
  - **CSV Formula Injection Safeguard (`BillingInvoiceController.php`):** Streaming CSV export sanitizes cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing a single quote `'`.
  - **Starter Tier Write Gating (`ClinicPackageController.php`):** Added `PLAN_UPGRADE_REQUIRED` check to `authorizePackageWrite()` so write endpoints return explicit plan upgrade notices on `clinic-starter`.
- **Phase 2 Complete Integrated Patient Lifecycle (`tests/Feature/Integration/FullPatientLifecycleIntegrationTest.php`):**
  - **1 passed (75 assertions)** in `26.30s` across all 20 sequential workflow steps in one tenant (`Patient registration` -> `Doctor assignment` -> `Fixed appointment booking` -> `Public token confirmation` -> `Reception check-in & queue ticket` -> `Doctor DCC Call Next & chair session` -> `Clinical workspace open, treatment ledger with TDY, SOAP notes, attachment upload, odontogram condition` -> `Visit completion & chair release` -> `Clinical invoice generation` -> `Partial POS cash payment` -> `Balance reconciliation` -> `Package enrollment` -> `Installment payment` -> `Clinical vs Package source reconciliation` -> `Admin invoice void & package balance restoration` -> `Role re-login` -> `Expired Clinic B read-only 403` -> `Starter Clinic C plan upgrade 403` -> `Cross-tenant isolation`).
- **Phase 4 Slice 6 — Follow-Up Center Parity (`LEGACY-FUP-01..02` & `DEF-S6-01`):**
  - **Resolved `DEF-S6-01` (`FollowUpCenterController.php`):** Replaced all `$user->role` checks with `resolveAuthorizedRole()` verifying active `TenantMembership` and `BranchMembership` roles, scoped doctor views and accessible patient dropdowns to assigned/treated patients, and isolated `NotificationDelivery` queries/retries strictly to the active branch.
  - **Implemented Bulk Resend Pending Confirmations (`LEGACY-FUP-02`):** Added `POST /app/follow-ups/bulk-resend` (`FollowUpCenterController@bulkResendPendingConfirmations`) and `Bulk Resend Pending` UI CTA (`data-testid="btn-bulk-resend-confirmations"` in `FollowUp/Index.tsx`), enforcing `confirm_bulk: true`, 60-second cooldown duplicate suppression, missing-email skip tracking, `followup.bulk_resend_confirmations` audit logging, and expired subscription read-only blocking (`403`).
  - **PHPUnit Acceptance (`tests/Feature/Notification/Slice6FollowUpCenterParityTest.php`):** **3 passed (42 assertions)** in `25.77s`.
  - **Browser Acceptance (`tests/e2e/integrated_patient_journey.spec.ts`):** **1 passed (9.3s)** in headless Chromium (`1440x900` + `390x844`), generating visual evidence artifacts `s6-01-followup-legacy-tabs.png` through `s6-06-clinicb-readonly-followup.png`.
- **Phase 5 Post-Parity Messenger-First Specification:**
  - Authored `docs/legacy-migration/07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md` (status: `SPECIFICATION_COMPLETE — IMPLEMENTATION_GATED` behind `06-NEW-ROADMAP-GATE.md`). No live Meta tokens or webhooks provisioned.

---

### Slice 5 — Clinic Packages, Enrollments, Installments, Authoritative Financial Ledger, Billing Center & Receipts (`LEGACY-BIL-01..03`) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T18:32+08:00` on `staging` working tree.
- **Defects Resolved:**
  - `DEF-S5-01` (`PatientPackageTab.tsx`): Fixed empty-state enrollment CTA. When `isReadOnly` is true, replaced `+ Enroll Patient in Clinic Package` button with `<span data-testid="package-enroll-readonly-badge">Enrollment Disabled (Read-Only Mode)</span>`. Guarded `handleEnrollSubmit` and `handlePaymentSubmit` against read-only execution.
- **Backend Implementations & Security Protections Added:**
  - **Clinic Package Catalog (`LEGACY-BIL-01`):** Eager-loaded package creator on `ClinicPackageController@index`. Added case-insensitive package name uniqueness validation per tenant. Enforced contractual price locking rule (`applied_cannot_edit`): packages with active patient enrollments cannot alter `contract_amount` or `payment_type`. Added Pro-tier plan check: Starter-tier (`clinic-starter`) receives 403 `PLAN_UPGRADE_REQUIRED`.
  - **Patient Package Enrollment & Amortization (`LEGACY-BIL-02`):** Implemented independent contractual price snapshotting (`total_payable` = `contract_amount - discount_amount`). Enforced single active package rule per patient (canceling previous active package on re-enrollment). Guarded installment payments against overpayment (payment amount cannot exceed `remaining_balance`). Automatically transitioned package to `COMPLETED` when remaining balance reaches zero.
  - **Authoritative Financial Ledger & Billing Center (`LEGACY-BIL-03`):** Updated `BillingInvoiceController` with segmented `source` filter (`all`, `clinical`, `package`) to distinguish visit-based clinical invoices from package installment invoices. Added date range filtering (`from_date`, `to_date`) and streaming CSV export (`export=csv`). Added admin-only invoice voiding (`voidInvoice`) with reason logging to `security_audit_events`. Linked void transactions to package payments: voiding an invoice linked to a `PackagePayment` marks the payment status as `voided` and restores the patient's package `amount_paid` and `remaining_balance`, reverting `COMPLETED` packages to `ACTIVE`.
- **Frontend Workspace & Billing Parity:**
  - `Packages.tsx`: Added `Created Date & Creator` column displaying package creator's name and created timestamp. Added test IDs (`btn-create-clinic-package`, `input-package-name`, `input-contract-amount`, `input-discount-percent`, `btn-submit-create-package`).
  - `PatientPackageTab.tsx`: Fixed `DEF-S5-01` read-only empty state. Added comprehensive test IDs for package enrollment, notes, and installment payment modal.
  - `Workspace.tsx`: Initialized `activeTab` from URL query parameter (`?tab=packages`) and added navigation test IDs (`cw-tab-clinical`, `cw-tab-overview`, `cw-tab-timeline`, `cw-tab-billing`, `cw-tab-packages`).
  - `Billing/Index.tsx`: Added segmented source filter buttons (`All Sources`, `Clinical`, `Package`), date range pickers, CSV export button, and package source badges.
- **Vitest Unit Suite (`resources/js/__tests__/ClinicPackagesAndInstallmentsParity.test.tsx`):**
  - **5 passed (5 tests)** in `1.49s`:
    1. `renders Clinic Packages management page with contract terms and Page 119 lock indicators`: PASSED.
    2. `enforces Manual Page 119 edit-lock notice and field disabling when editing an enrolled package`: PASSED.
    3. `renders PatientPackageTab with active package, remaining balance, and payment ledger`: PASSED.
    4. `renders empty state when patient has no active package`: PASSED.
    5. `enforces read-only mode by disabling package enrollment in empty state (DEF-S5-01)`: PASSED.
- **PHPUnit Feature Acceptance:**
  - `tests/Feature/Billing/Slice5PackagesAndBillingParityTest.php`: **8 passed (86 assertions)** in `27.57s`:
    1. `test_admin_can_create_edit_and_archive_clinic_package_with_creator_and_uniqueness`: PASSED.
    2. `test_package_applied_cannot_edit_invariant_locks_contract_terms_when_enrolled`: PASSED.
    3. `test_patient_package_enrollment_snapshots_contract_price_independently`: PASSED.
    4. `test_package_installment_payments_update_balances_and_generate_invoices`: PASSED.
    5. `test_expired_subscription_blocks_package_mutations_and_payments_with_read_only_mode`: PASSED.
    6. `test_starter_plan_blocks_billing_hub_and_packages_catalog`: PASSED.
    7. `test_billing_source_filter_reconciliation_between_clinical_and_package_invoices`: PASSED.
    8. `test_admin_only_invoice_void_reconciles_package_payment_and_balances_with_audit_log`: PASSED.
  - `tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php`: **11 passed (56 assertions)** in `25.37s`.
  - `tests/Feature/Clinical/Slice4ClinicalWorkspaceParityTest.php`: **9 passed (61 assertions)** in `24.40s`.
- **Browser Acceptance (`tests/e2e/slice5_billing_packages_local.spec.ts`):** **1 passed (13.4s)** in headless Chromium (`1440x900` + `390x844`), zero uncaught page errors, zero HTTP 500s:
  1. Org owner logged in, navigated to `/app/billing/packages`, verified creator column and existing catalog.
  2. Opened Create Package modal, entered details for `Invisalign Comprehensive Teen`, and created package.
  3. Navigated to Clinical Workspace Packages tab for patient Antonio Luna, verified empty state and enrolled in package.
  4. Recorded installment payment of ₱15,000.00 via modal, verified running balance reduced to ₱25,500.00.
  5. Navigated to `/app/billing`, filtered by `Package` source, verified package installment row with badge.
  6. Opened Official Receipt / Invoice Ledger modal, verified payment details and line items.
  7. Verified mobile responsive layout on 390x844 viewport.
  8. Switched tenant to Expired Clinic B, verified empty-state `+ Enroll` is hidden and `Enrollment Disabled (Read-Only Mode)` badge is displayed (`DEF-S5-01`).
- **Visual Evidence Artifacts Saved to Artifact Directory:**
  - `s5-01-clinic-packages-catalog.png`: Clinic packages catalog with Date Created & Creator column and active locks.
  - `s5-02-create-package-modal.png`: Create clinic package modal with contract terms and discount settings.
  - `s5-03-patient-package-tab.png`: Patient package tab with active contract, running balance, and installment ledger.
  - `s5-04-record-installment-modal.png`: Record installment payment modal with payment method and remarks.
  - `s5-05-billing-hub-source-filter.png`: Billing Hub with segmented source filter (`Package`) and CSV export.
  - `s5-06-official-receipt-drawer.png`: Official invoice & payment ledger modal displaying transaction receipt.
  - `s5-07-billing-mobile-390.png`: Mobile 390x844 responsive layout of Billing Center.
  - `s5-08-clinicb-readonly-billing.png`: Expired Clinic B read-only package tab with `DEF-S5-01` enrollment disabled badge.
- **Clean Database Restoration:**
  - Executed `php artisan migrate --force && php artisan db:seed --class=DevHarnessSeeder`.

---

### Master Continuation — Financial Stabilization, 20-Step Integrated Patient Journey & Slice 6 Follow-Up Center Parity (`LEGACY-FUP-01..02`) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T19:21+08:00` on `staging` working tree.
- **Phase 1 Financial Stabilization:**
  - **Active Package Replacement Guard (`EnrollPatientPackageAction.php`, `PatientPackageController.php`):** Enrolling a patient who already holds an `ACTIVE` package now throws `422 ValidationException` unless `replace_active: true` and a required `replacement_reason` are explicitly provided, logging `billing.patient_package.replaced` to `security_audit_events`.
  - **CSV Formula Injection Safeguard (`BillingInvoiceController.php`):** Streaming CSV export sanitizes cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing a single quote `'`.
  - **Starter Tier Write Gating (`ClinicPackageController.php`):** Added `PLAN_UPGRADE_REQUIRED` check to `authorizePackageWrite()` so write endpoints return explicit plan upgrade notices on `clinic-starter`.
- **Phase 2 Complete Integrated Patient Lifecycle (`tests/Feature/Integration/FullPatientLifecycleIntegrationTest.php`):**
  - **1 passed (75 assertions)** in `26.30s` across all 20 sequential workflow steps in one tenant (`Patient registration` -> `Doctor assignment` -> `Fixed appointment booking` -> `Public token confirmation` -> `Reception check-in & queue ticket` -> `Doctor DCC Call Next & chair session` -> `Clinical workspace open, treatment ledger with TDY, SOAP notes, attachment upload, odontogram condition` -> `Visit completion & chair release` -> `Clinical invoice generation` -> `Partial POS cash payment` -> `Balance reconciliation` -> `Package enrollment` -> `Installment payment` -> `Clinical vs Package source reconciliation` -> `Admin invoice void & package balance restoration` -> `Role re-login` -> `Expired Clinic B read-only 403` -> `Starter Clinic C plan upgrade 403` -> `Cross-tenant isolation`).
- **Phase 4 Slice 6 — Follow-Up Center Parity (`LEGACY-FUP-01..02` & `DEF-S6-01`):**
  - **Resolved `DEF-S6-01` (`FollowUpCenterController.php`):** Replaced all `$user->role` checks with `resolveAuthorizedRole()` verifying active `TenantMembership` and `BranchMembership` roles, scoped doctor views and accessible patient dropdowns to assigned/treated patients, and isolated `NotificationDelivery` queries/retries strictly to the active branch.
  - **Implemented Bulk Resend Pending Confirmations (`LEGACY-FUP-02`):** Added `POST /app/follow-ups/bulk-resend` (`FollowUpCenterController@bulkResendPendingConfirmations`) and `Bulk Resend Pending` UI CTA (`data-testid="btn-bulk-resend-confirmations"` in `FollowUp/Index.tsx`), enforcing `confirm_bulk: true`, 60-second cooldown duplicate suppression, missing-email skip tracking, `followup.bulk_resend_confirmations` audit logging, and expired subscription read-only blocking (`403`).
  - **PHPUnit Acceptance (`tests/Feature/Notification/Slice6FollowUpCenterParityTest.php`):** **3 passed (42 assertions)** in `25.77s`.
  - **Browser Acceptance (`tests/e2e/integrated_patient_journey.spec.ts`):** **1 passed (9.3s)** in headless Chromium (`1440x900` + `390x844`), generating visual evidence artifacts `s6-01-followup-legacy-tabs.png` through `s6-06-clinicb-readonly-followup.png`.
- **Phase 5 Post-Parity Messenger-First Specification:**
  - Authored `docs/legacy-migration/07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md` (status: `SPECIFICATION_COMPLETE — IMPLEMENTATION_GATED` behind `06-NEW-ROADMAP-GATE.md`). No live Meta tokens or webhooks provisioned.

---

### P0 Legacy Button Name & Interaction Parity Remediation (Modules M1–M7) *(Local Docker + MySQL Verified — Staging Deploy & Owner UAT Pending)*
- **Environment & Date:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000` + `dentra-s0-mysql` `clinic_v2_testing`), directly observed `2026-11-09T20:30–20:42+08:00` on `staging` working tree above commit `140ec22`.
- **Master Control Inventory:** Authored [`08-LEGACY-V2-BUTTON-AND-INTERACTION-PARITY.md`](./08-LEGACY-V2-BUTTON-AND-INTERACTION-PARITY.md) documenting M1–M7 controls across `Staff/Dashboard.tsx`, `Calendar.tsx` / `AppointmentQuickView.tsx` / `CreateAppointmentModal.tsx`, `Patients/RegistryShell.tsx` (`PatientDirectoryService.php`), `DCC/CommandCenter.tsx` (`DoctorCommandCenterController.php`), `Clinical/Workspace.tsx`, `Billing/Packages.tsx` / `Billing/Index.tsx` / `PatientPackageTab.tsx`, and `FollowUp/Index.tsx`.
- **Key Functional & Label Remediations Observed:**
  - **M1 (`Staff/Dashboard.tsx`):** Added `#searchWorkspace` (`Search appointments...`), replaced `—` non-check-in row cell with `View` link to `/app/patients?patient_id={id}`, added `?patient_id=` walk-in selector prefill, and standardized Walk-In Ticket modal actions to `Print Ticket Slip`, `Public Screen`, `Done`.
  - **M2 (`AppointmentQuickView.tsx`, `CreateAppointmentModal.tsx`):** Standardized `Details`, `More Options` -> `Copy Link` / `Duplicate`, `Save Appointment`, `Search Assigned Patient...`, and fixed `View Patient Record` / `Open Patient Ledger` deep links to `/app/patients?patient_id={id}` (and `&tab=billing`) instead of raw JSON routes.
  - **M3 (`Patients/RegistryShell.tsx`, `PatientDirectoryService.php`):** Added `?patient_id=X&tab=Y` deep-link auto-open into the 7-tab Patient Profile modal; standardized `Patient Registration` (`title="Add Patient"`), `Open Record`, `Back to Patient Directory`, `Create Appointment`, `Transfer Doctor`, `Release Patient`; embedded full `PatientPackageTab` inside the Profile `Package` tab so `Avail Package Now`, `Enroll Patient`, `Record Payment`, and `Package Payment History` execute in-place without closing the parent profile modal; updated `PatientDirectoryService::applySearchFilters()` Mode D regex to retain Unicode digits (`\p{N}`) while stripping SQL/wildcard punctuation so alphanumeric surnames (`Valdez-P58LS`) search accurately.
  - **M4 (`DCC/CommandCenter.tsx`, `DoctorCommandCenterController.php`):** Guaranteed real persisted `visit_id` resolution on active queue tickets and resolved `$effectiveAccess` cleanly inside `buildSummary()` when a `current` queue ticket lacks `visit_id` (preserving read-only guard on expired subscriptions); wired `Next Patient` and Hero `Workspace` direct navigation to `/app/clinical/encounters/{visit_id}`; populated status-dependent Today's Appointments actions (`Workspace`, `Next Patient`, `Check In`, `View Record`, `Reschedule` modal -> `Save & Schedule`); standardized `+ Add Walk-In` modal (`Assign to Me`, `Add Walk-in`) and Pending Walk-ins row action (`Claim`).
  - **M5 (`Clinical/Workspace.tsx`):** Standardized the 8 sticky bottom toolbar buttons (`+ Add Row`, `Save`, `Docs`, `Notes` with `Notes & History` title, `Revert`, `No Show`, `Complete`, `Close`), added `hasUnsavedChanges` dirty-state confirmation guard on `Close`, replaced missing-glyph Unicode emojis with Bootstrap Icons (`bi-floppy`, `bi-folder2-open`, `bi-journal-text`, `bi-arrow-counterclockwise`, `bi-x-lg`, `bi-check-lg`), and added `flex-wrap` pill layout on mobile `390x844`.
  - **M6 (`Billing/Packages.tsx`, `Billing/Index.tsx`, `PatientPackageTab.tsx`):** Standardized `Create Package`, `Save Package`, `Edit`, `Archive`, `Avail Package Now`, `Enroll Patient`, `Record Payment`, `Package Payment History`, `Void Invoice`.
  - **M7 (`FollowUp/Index.tsx`):** Standardized 6 tabs (`All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, `Ready to Schedule`), added `Apply` / `Reset` filter buttons and `Bulk Resend Confirmation Emails`, added row actions (`Confirm`, `Send`, `Remind`, `Reschedule`, `Cancel`, `View Billing`, `Review Availability`, `Patient Record`), and built in-page Reschedule Modal, Cancel Modal, and Patient Availability Review Modal (`Schedule Appointment`).
- **Checks Executed After Final Code Edits (Directly Observed):**
  - **Production Vite Build:** `NODE_OPTIONS="--max-old-space-size=2048" ./node_modules/.bin/vite build` -> **PASSED** (`6.23s`, `871 modules`).
  - **Playwright New Parity E2E (`tests/e2e/legacy_button_interaction_parity.spec.ts`):** **1 passed (39.0s)** in headless Chromium (`1440x900` + `390x844` mobile), verifying M1–M7 button labels, deep links, alphanumeric directory search, inline Package enrollment, Follow-Up modals/DB mutations, DCC `Workspace` direct routing, dirty-state `Close` guard, and mobile sticky toolbar wrapping; screenshots saved & visually verified:
    - `parity-01-staff-ticket-slip-modal.png`
    - `parity-02-patient-profile-package-tab.png`
    - `parity-03-packages-catalog-buttons.png`
    - `parity-04-followup-availability-modal.png`
    - `parity-05-dcc-live-queue-serving.png`
    - `parity-06-clinical-workspace-toolbar.png`
    - `parity-07-mobile-390-workspace-toolbar.png`
  - **Playwright WS1 Regression Batch (7 spec files):** `integrated_patient_journey.spec.ts`, `slice1_full_parity_local.spec.ts`, `slice2_calendar_parity_local.spec.ts` (3 tests), `slice3_queue_reception_dcc_local.spec.ts`, `slice4_clinical_workspace_local.spec.ts`, `slice5_billing_packages_local.spec.ts`, `walkin_ticket_and_public_display.spec.ts` -> **9 passed (3.3m)**.
  - **Vitest (`CI=true ./node_modules/.bin/vitest run --pool=forks`):** **45 passed, 2 pre-existing failures** (`5/6` files passed: `FrontendFoundation.test.tsx` `13/13`, `ClinicPackagesAndInstallmentsParity.test.tsx` `5/5`, `ClinicalWorkspaceParity.test.tsx` `6/6`, `ProcedureCatalogAndDccModalParity.test.tsx` `2/2`, `AppointmentCalendar.test.tsx` `16/16`; `OdontogramParity.test.tsx` `3/5` passed with 2 pre-existing heading/arch label mismatches from commit `c3ee228`).
  - **TypeScript Check (`./node_modules/.bin/tsc --noEmit`):** **10 pre-existing errors** in 7 files (`OdontogramChart.tsx` x2, `Admin/AuditLogs.tsx` x1, `Billing/Index.tsx` L106/108 pre-existing `EffectiveAccessProjection` fields x2, `Errors/RestrictedAccess.tsx` x1, `dentra_sso_boundary_security.spec.ts` x1, `slice3_queue_reception_dcc_local.spec.ts` x2, `slice4_clinical_workspace_local.spec.ts` x1); zero new TS errors introduced.
  - **PHPUnit Feature Regression:**
    - `docker exec dentra-web php artisan test --filter="Slice|ClinicPackage|PatientDoctor|PatientDirectory|FullPatientLifecycle|Appointment|ClinicalEncounter|Queue|FollowUp"` -> **244 passed, 3 failed (1461 assertions)** (`115.35s`), with `PatientDirectoryTest` (`19/19`) passing; after fixing the test assertion typo `currentTicket` -> `currentPatient` in `Slice3ReceptionAndDccParityTest.php`, `docker exec dentra-web php artisan test tests/Feature/Queue/Slice3ReceptionAndDccParityTest.php` -> **8 passed (61 assertions)** (`38.17s`); the remaining **2 failures** are pre-existing in legacy `ClinicalEncounterParityTest.php` (missing `TenantSubscription` row fails `DEF-S4-01` closed subscription check with `403`).
  - **Clean DB Restoration:** `php artisan migrate --force && php artisan db:seed --class=DevHarnessSeeder && php artisan db:seed --class=ProcedureTemplateSeeder` -> **restored** (`tenants: 2`, `branches: 3`, `patients: 3`, `procedures: 20`).
- **Remaining Blocker for Final `verified` Sign-Off:** Local Docker verification complete; staging VPS deployment and human operator UAT sign-off remain pending.

---

### Slice 7 — Legacy SQL Data Migration, Crosswalk, Attachment Copy, Reconciliation & Rollback (`LEGACY-MIG-01`) *(Local Docker + Real Dump Rehearsal Verified — Staging Cutover Blocked Pending VPS Backup Proof & Owner UAT)*
- **Environment & Date:** Local Docker stack (`dentra-web` + `dentra-s0-mysql` `clinic_v2_testing`), observed `2026-11-09T21:30–21:33+08:00` on `staging` working tree above commit `140ec22`. Zero real PII/PHI recorded anywhere in logs, tests, or vault.
- **Schema, Services & Command Added:**
  - `database/migrations/2026_11_09_140000_create_legacy_id_crosswalks_table.php` & `app/Models/LegacyIdCrosswalk.php` (`uq_crosswalk_tenant_source`, `migration_batch`, SHA-256 `source_checksum`, non-PII rollback `metadata`).
  - `app/Domains/Migration/Services/LegacySqlDumpParser.php`: Streaming MySQL DDL/INSERT parser supporting chunked 64KB reads, escaped quotes, backticks, comments (`-- `, `#`, `/* */`), and target legacy table filtering across all 65 tables.
  - `app/Domains/Migration/Services/LegacyMigrationService.php`: Implemented 17-stage `migrateFromSqlDump()` (AES-256-GCM PII encryption + HMAC blind indexes, `--sanitize` masking for BOTH patients and workforce users, non-E164 phone envelope fallback, `0000-00-00` nullable date handling, standalone `medical_records` migration as locked historical SOAP visits, FDI tooth validation `11–48`/`51–85`, SHA-256 verified attachment stream-copy to `Storage::disk('local')`, lossless invoice & package contract balance reconciliation, anomaly summary detection) + deterministic `rollbackBatch()` with circular-FK cleanup, `reused_existing` preservation, private file removal, and `legacy.migration.rolled_back` security audit logging.
  - `app/Console/Commands/MigrateLegacyClinicDataCommand.php`: Fails closed (`FAILURE`) if invoked without `--source=`, `--rollback`, or explicit `--use-sample-dataset` (`DEF-S7-01`); validates `--backup-proof=` file readability/hash and requires `--backup-proof=` for live imports on `staging`/`production`.
- **Automated Feature Parity & Security (`tests/Feature/Migration/Slice7LegacySqlMigrationParityTest.php`):**
  - **6 passed (142 assertions)** in `29.91s`:
    1. `test_cli_fails_closed_without_explicit_source_rollback_or_sample_opt_in_and_validates_backup_proof`
    2. `test_sql_dump_dry_run_parses_mysql_dump_detects_anomalies_and_verifies_attachments_with_zero_writes`
    3. `test_live_sanitized_sql_import_encrypts_pii_writes_crosswalks_copies_attachments_and_enforces_security` (verified `GET /app/clinical/encounters/{visit}/attachments/{attachment}` returns `200 OK` byte-exact SHA-256 to authorized doctor, `403` to reception `staff`, `404` to cross-tenant doctor)
    4. `test_live_unsanitized_import_encrypts_malformed_non_e164_phone_without_failure`
    5. `test_live_sql_rerun_is_strictly_idempotent_without_duplicates_or_balance_drift`
    6. `test_deterministic_batch_rollback_restores_pre_import_state_preserving_existing_and_other_tenant_data`
- **Non-Destructive Real-Dump CLI Rehearsal (`/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql` -> disposable container `/tmp/legacy_rehearsal`, removed after check):**
  - **Source Digest:** `1,896,187` bytes, `65` DDL tables parsed, SHA-256 `be5735ce2cb87f4da80d6d05c020e7fd3a7e00d198155299740a8565749bd6e1`.
  - **Dry-Run (`--dry-run --sanitize --json`):** Exited `0`, `reconciled: true`, `conflicts: []`, **ZERO DB writes** verified (`patients: 3->3`, `visits: 1->1`, `invoices: 0->0`, `crosswalks: 0->0`), detected expected legacy anomalies cleanly (`INVOICE_ITEM_ORPHAN_INVOICE_ID: 615`, `VISIT_SERVICE_ORPHAN_VISIT: 24`, `QUEUE_BLANK_STATUS: 21`, `INVOICE_PAID_WITHOUT_TX: 18`, `INVOICE_ITEMS_TOTAL_MISMATCH: 12`, `APPT_LEGACY_UNKNOWN_SCHEDULING_TYPE: 10`, `PRESCRIPTION_ORPHAN_RECORD_REF: 10`, `PACKAGE_PAYMENT_ORPHAN_RECORDER: 8`, `RELEASE_LOG_ORPHAN_PATIENT: 6`, `PATIENT_PACKAGE_BALANCE_VARIANCE: 4`, `AVAILABILITY_INVITE_ORPHAN_PATIENT: 3`, `VISIT_ORPHAN_APPOINTMENT_REF: 3`, `VISIT_ORPHAN_QUEUE_REF: 3`, `APPT_TRANSFERRED_STATUS_MAPPED: 1`, `ATTACHMENT_FILE_MISSING_ON_DISK: 1`, `ATTACHMENT_ORPHAN_VISIT_ID: 1`, `MEDICAL_RECORD_ORPHAN_DOCTOR_REF: 1`, `NON_FDI_TOOTH_NUMBER: 1`, `PATIENT_ASSIGNMENT_ORPHAN_PATIENT: 1`).
  - **Disposable-Tenant Live Sanitized Import (`--sanitize --backup-proof=... --batch=REHEARSAL-S7-01`):** Exited `0`, `reconciled: true`; independent MySQL query confirmed: `patients: 22` (`22/22` AES-256-GCM encrypted phones + `SyntheticPatient*` masking), `workforce_users: 9`, `doctor_assignments: 43`, `release_logs: 10`, `appointments: 111`, `queue_tickets: 83`, `patient_visits: 81` (`54` visits + `27` standalone `medical_records`), `clinical_notes: 81`, `visit_treatment_ledgers: 25`, `ledger_edit_logs: 2`, `patient_tooth_records: 2` (FDI only; non-FDI `'3'` excluded cleanly), `visit_attachments: 2` (SHA-256 verified byte-exact on disk: `342737` bytes & `842329` bytes), `clinic_packages: 4`, `patient_packages: 10`, `package_payments: 12`, `invoices: 64`, `invoice_items: 54`, `payment_transactions: 46`, `clinical_follow_ups: 2`, `crosswalks: 586`. Exact MySQL `SUM` reconciliation confirmed: Invoices Total `₱138,380.00`, Paid `₱113,560.00`, Balance `₱24,820.00`, Payment Transactions `₱74,810.00`, Package Contracts `₱455,000.00`, Package Remaining `₱318,050.00`, Package Payments `₱32,050.00`.
  - **Idempotent Rerun:** Exited `0`, `0` newly migrated records across all 19 counters.
  - **Deterministic Rollback (`--rollback --batch=REHEARSAL-S7-01`):** Exited `0`, `rolled_back: true`, `files_deleted: 2`, `crosswalks_removed: 586`; independent MySQL query confirmed `0` leftover migrated rows in rehearsal tenant, `legacy.migration.rolled_back` security audit recorded, and pre-existing seeded patients (`3 -> 3`) untouched. Disposable rehearsal tenant & `/tmp/legacy_rehearsal` cleanly deleted.
- **Slices 1–7 Targeted PHPUnit Regression Run:**
  - `docker exec -i dentra-web php artisan test tests/Feature/Migration/Slice7LegacySqlMigrationParityTest.php tests/Feature/Operations/CompleteClinicOperationsAndParityTest.php tests/Feature/Patient/PatientDirectoryTest.php tests/Feature/Clinical/Slice4ClinicalWorkspaceParityTest.php tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php tests/Feature/Billing/Slice5PackagesAndBillingParityTest.php tests/Feature/Notification/Slice6FollowUpCenterParityTest.php tests/Feature/Integration/FullPatientLifecycleIntegrationTest.php --stop-on-failure` -> **63 passed (638 assertions)** in `47.61s`.
- **Remaining Blocker for Live Cutover & `verified` Sign-Off:** VPS SSH backup verification and human owner UAT sign-off on staging remain `BLOCKED` / pending before any production import or promotion beyond `REVIEW`.

---

## 5. Pre-Release Master Hardening Audit & Regression Closure (Observed `2026-11-10`)

- **Repository & Environment Check (`2026-11-10T05:53+08:00`):**
  - Branch: `staging`, local `HEAD`: `41b0b938048b1d06e93d11dd1d6e503692a9c714` (`1` commit ahead of `origin/staging` `140ec2293b94babb570b9c37a07ddc0f2047f339`) + working tree fixes across M1–M7, Slice 7, and hardening test closures.
  - Local Docker runtime: `dentra-web` (`dentra-s0-php82:latest`, **PHP `8.2.35`**, `/app`), **MySQL `8.4.11`**, **Redis `7.4.11`**, **Node `v22.21.1`**, **Composer `2.10.3`** (`http://127.0.0.1:8000/health` HTTP `200`).
  - Live staging probe (`https://clinicstaging.xoftwarex.com/api/health` & `/health`): observed **`HTTP/2 502`** (Nginx Gateway error) on `2026-11-10T05:53+08:00`; remote Hostinger VPS (`187.124.139.188`) SSH remains unavailable, keeping remote deployment and live staging inspection **BLOCKED**.
  - `phpunit.xml` isolation verified: PHPUnit targets dedicated schema `clinic_v2_phpunit_test`, keeping browser sandbox `clinic_v2_testing` (`19` patients, `43` appointments, `7` invoices) untouched.
- **Closed Pre-Existing Regression Failures:**
  1. `OdontogramParity.test.tsx` (`2` prior label/arch mismatches) -> repaired cleanly; Vitest `6/6` files / `47/47` green.
  2. `10` prior TypeScript errors across `OdontogramChart.tsx`, `Admin/AuditLogs.tsx`, `Billing/Index.tsx`, `Errors/RestrictedAccess.tsx`, and Playwright specs -> **repaired to `0` errors**.
  3. `ClinicalEncounterParityTest.php` (`2` missing `TenantSubscription` fixtures) & `Slice3ReceptionAndDccParityTest.php` (`currentTicket` -> `currentPatient`) -> **repaired cleanly without weakening tenant/subscription enforcement**.
- **Final Frozen Post-Edit Test Matrix (Directly Observed After Last Code Edit):**
  - **TypeScript (`./node_modules/.bin/tsc --noEmit`):** **`0` errors**.
  - **Vitest (`CI=true ./node_modules/.bin/vitest run --pool=forks`):** **`6` files / `47` passed (`0` failed)** in `9.61s`.
  - **Production Vite Build (`NODE_OPTIONS="--max-old-space-size=2048" ./node_modules/.bin/vite build`):** **`871` modules compiled (`0` errors)** in `8.84s`.
  - **Full PHPUnit Suite (`php artisan test` -> `clinic_v2_phpunit_test`):** **`647` passed (`3,918` assertions), `0` failed** in `244.28s`.
  - **Targeted Security & Tenant/Branch Isolation PHPUnit Run (`Security`, `TenantIsolationTest`, `BranchIsolationTest`, `PatientTenantIsolationTest`):** **`116` passed (`614` assertions), `0` failed** in `59.84s`.
  - **Full Playwright Browser E2E Suite (`8` spec files / `10` tests on `http://127.0.0.1:8000`):** **`10` passed (`0` failed)** in `4.1m` (including modal-stacking `Escape` key closing child modal only while retaining Patient Profile selection, and Clinical Workspace `Close` dirty-state unsaved changes confirmation guard). Clean sandbox state restored via `migrate --force`, `DevHarnessSeeder`, `ProcedureTemplateSeeder`.
- **Isolated Backup & Restoration Proof Drill + Structured `--backup-proof` Verification (Observed `2026-11-10`):**
  - Validated full MySQL dump of synthetic `clinic_v2_testing` (`377,805` bytes, SHA-256 `3ca92737a5781b94d8ed811eb218aedb0cc563292d65f8da8c612e87b292de3e`) + compressed `/app/storage/app/private` archive (`2,443` bytes, `37` files, SHA-256 `57e712ededf9b5f8a780c3d1418f7e734053e802c826321d297d8fd6b2d3df81`).
  - Restored cleanly into isolated schema `clinic_v2_restore_verify`, confirming identical table counts (`73 = 73`) and exact row counts (`patients: 21=21`, `appointments: 57=57`, `queue_tickets: 3=3`, `patient_visits: 30=30`, `invoices: 10=10`, `clinic_packages: 6=6`).
  - Verified structured JSON `--backup-proof` enforcement in `MigrateLegacyClinicDataCommand::validateBackupManifest()` against real 65-table `clinic_db.sql` (`--dry-run --sanitize --json` exited `0`, `reconciled: true`, `conflicts: []`, `isolated_restore_verified: true`, `backup_proof_sha256: fb06b8db2c4632d4521012bc4ce7fbc7677dec363fb41f40652583eb648df8f7`, zero DB writes confirmed).
- **Published Hardening & Governance Deliverables:**
  - [`09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`](./09-HISTORICAL-DATA-EXCEPTION-REGISTER.md) — 65-table 6-category split (`7+13+4+29+7+5=65`), full 9-attribute `EX-01..EX-13` exception register (including `EX-06` `4` legacy `partial` invoices `100%` covered by transactions = `₱0.00` balance), `₱0.00` drift reconciliation, and rollback consistency analysis.
  - [`10-CLINIC-OPERATOR-UAT-PACK.md`](./10-CLINIC-OPERATOR-UAT-PACK.md) — 7-role UAT scripts, master E2E & historical check, and separate Clinical/Accounting exception acceptance sheet (human sign-off pending).
  - [`11-RELEASE-AND-INFRASTRUCTURE-READINESS.md`](./11-RELEASE-AND-INFRASTRUCTURE-READINESS.md) — Git/Docker/migration inventory (`73` migrations with SHA-256 digests), `.env.example` gaps, backup/restore runbook, and explicit WS2/HTTP-502/SSH blockers (`NO-GO` for remote deploy/cutover).

---

## 6. Master Continuation — Staging `502` Forensics, PHP `8.3.36` Container Parity, Pending Migrations `#67–#73` & `CR-001` / `CR-2026-11-09-01` Hardening (Observed `2026-11-10`)

- **Live Staging Non-Invasive Diagnostic Probe (`2026-11-10T09:23+08:00`):**
  - `https://clinicstaging.xoftwarex.com/robots.txt` -> **`HTTP/2 200`** (`server: nginx/1.31.8`, custom headers from [`docker/nginx/default.conf`](../../docker/nginx/default.conf) present); `/favicon.ico` -> **`HTTP/2 204`**; `/.env` -> **`HTTP/2 403`**; `/build/manifest.json` -> **`HTTP/2 404`**; `/manifest.json`, `/images/brand/dominguez-logo-full.png`, `/health`, and `/api/health` -> **`HTTP/2 502`** (157-byte Nginx gateway response).
  - Central sibling platform `https://staging.xoftwarex.com/` on Hostinger VPS (`187.124.139.188`) -> **`HTTP/2 200`**.
  - Dual-stack DNS check observed `clinicstaging.xoftwarex.com` advertising IPv6 `AAAA` (`2a02:4780:59:9b85::1`) alongside IPv4 `187.124.139.188`; `curl -6` returned `Couldn't connect to server` while `curl -4` reached Nginx `1.31.8` and returned `502` on dynamic FastCGI routes.
  - **Root Cause Summary (`BLK-INFRA-502`):** Edge Traefik + `dentra_staging_web` are up on IPv4, whereas PHP-FPM upstream `app:9000` (`dentra_staging_app`) is unreachable/crashed or stale-cached in Nginx and `/public/build/manifest.json` is absent. Exact container exit trace on VPS remains **UNVERIFIED** without SSH/Dokploy console access (`BLK-INFRA-SSH`).
- **Phase 2 Deployment Hardening & PHP `8.3.36` Cold-Boot Verification (`dentra-v2-rc-php83:verify`):**
  - Hardened [`.dockerignore`](../../.dockerignore), [`.env.example`](../../.env.example), [`docker/nginx/default.conf`](../../docker/nginx/default.conf), [`docker/php/entrypoint.sh`](../../docker/php/entrypoint.sh), and [`docker-compose.dokploy.yml`](../../docker-compose.dokploy.yml): added Docker embedded DNS resolver (`127.0.0.11 valid=10s ipv6=off`) with variable `$php_fpm_upstream` in Nginx to prevent stale `502`s after `app` restarts; enforced git `100755` executable mode + explicit `/bin/sh` invocation on `entrypoint.sh`; ensured `storage/app/private` creation + dev-only `bootstrap/cache/packages.php` cleanup under `--no-dev`; fixed PHP-FPM socket+DB `healthcheck` + `start_period: 150s`, MySQL `SELECT 1`, Redis `ping --no-auth-warning`, and `depends_on: service_healthy`.
  - Built isolated image from [`docker/php/Dockerfile`](../../docker/php/Dockerfile) (**`PHP 8.3.36 NTS`**, all required extensions `pdo_mysql`, `redis`, `bcmath`, `zip`, `intl`, `pcntl`, `opcache`, `gd`, `sodium` verified), booted isolated cold MySQL `8.4.11` + authenticated Redis `7-alpine` + `app` (`73/73` cold migrations ran cleanly) + Nginx + `:ro` `worker` + `scheduler`, proved live Nginx recovery across `app` container recreation (IP change without restarting Nginx) returning `HTTP 200`, and executed PHP `8.3` smoke PHPUnit suites (`WebhookSecurityTest`, `SubscriptionLifecycleReconciliationTest`, `AuthoritativeSubscriptionVerificationTest`, `FullPatientLifecycleIntegrationTest`): **`62 passed (622 assertions), 0 failed`** in `81.81s`. Temporary `dentra_p83_*` containers/volumes/network cleaned up cleanly afterwards.
- **Phase 4 Pending Migrations `#67–#73` Audit:**
  - `#67` (`2026_11_07_193000_remediate_qa_clinic_b_synthetic_package_123.php`): skips `production`, targets synthetic QA Clinic B package `"123"` only when `enrollmentCount === 0`, reversible `down()`.
  - `#68–#72` (`2026_11_09_*`): purely additive columns/tables (`appointments.purpose`, `patient_doctor_assignments`, `patient_release_logs`, `patients` encrypted alert columns, `visit_treatment_ledgers.tdy`), all with reversible `down()`.
  - `#73` (`2026_11_09_140000_create_legacy_id_crosswalks_table.php`): Slice 7 crosswalk table with reversible `down()`.
- **Phase 7 WS1 Integration & Security Hardening (`CR-001` & `CR-2026-11-09-01` — Strictly Within WS1 Boundary):**
  - Updated [`config/services.php`](../../config/services.php), [`WebhookSecurityService.php`](../../app/Services/Webhook/WebhookSecurityService.php), [`ValidateWebhookSecurity.php`](../../app/Http/Middleware/ValidateWebhookSecurity.php), [`HealthCheckController.php`](../../app/Http/Controllers/Api/V1/HealthCheckController.php), [`WebhookController.php`](../../app/Http/Controllers/Api/V1/WebhookController.php), [`CapabilityResolverService.php`](../../app/Domains/Subscription/Services/CapabilityResolverService.php), [`TenantEffectiveAccess.php`](../../app/Domains/Subscription/Models/TenantEffectiveAccess.php), and [`PatientPackageController.php`](../../app/Http/Controllers/Web/PatientPackageController.php) for dual-key HMAC rotation (`XOFTWARE_WEBHOOK_PREVIOUS_SECRET`), dynamic `v1`/`v2` & `X-Signature-HMAC-SHA256` fallback, explicit `reason` (`timestamp_drift_exceeded` vs `signature_mismatch`), fail-closed `entitlement.updated` processing with `subscription_uuid` lookup fallback, monotonic/timestamp anti-reactivation checks, and instant cache fingerprint invalidation. Zero WS2 files touched.
  - Covered by new tests in [`WebhookSecurityTest.php`](../../tests/Feature/Security/WebhookSecurityTest.php) and [`SubscriptionLifecycleReconciliationTest.php`](../../tests/Feature/Security/SubscriptionLifecycleReconciliationTest.php). Ed25519 JWS header enforcement (`X-Signature-Ed25519` / `aud=satellite:{deployment_uuid}` + `payload_digest`), Dokploy VPS secret sync, and live joint Maya sandbox renewal remain gated external items (`BLK-INFRA-SSH` / `CR-001` / `CR-2026-11-09-01`).
- **Final Frozen Continuation Verification Matrix (`2026-11-10` After Last Code Edit):**
  - **TypeScript (`./node_modules/.bin/tsc --noEmit`):** **`0` errors**.
  - **Vitest (`CI=true vitest run --pool=forks`):** **`6` files / `47` passed (`0` failed)** (`7.18s`).
  - **Production Vite Build:** **`871` modules compiled (`0` errors, `6.44s`)**.
  - **Full PHPUnit (`dentra-web` PHP `8.2.35` -> isolated `clinic_v2_phpunit_test`):** **`651` passed (`3,958` assertions), `0` failed** (`266.34s`).
  - **Targeted Security & Tenant/Branch Isolation PHPUnit (`Security`, `TenantIsolationTest`, `BranchIsolationTest`, `PatientTenantIsolationTest`):** **`120` passed (`654` assertions), `0` failed** (`93.38s`).
  - **PHP `8.3.36` Container Smoke Suite (`WebhookSecurityTest`, `SubscriptionLifecycleReconciliationTest`, `AuthoritativeSubscriptionVerificationTest`, `FullPatientLifecycleIntegrationTest`):** **`62` passed (`622` assertions), `0` failed** (`81.81s`).
  - **Full 8-Spec Playwright Browser E2E Suite (`http://127.0.0.1:8000`):** **`10` passed (`0` failed)** (`5.1m`, `LD_LIBRARY_PATH=/home/zendrick/.local/playwright-libs/usr/lib/x86_64-linux-gnu`).
  - **Sandbox & Gate Integrity Check:** Restored clean local browser DB via `migrate --force` + `DevHarnessSeeder` + `ProcedureTemplateSeeder` (`clinic_v2_testing` preserved, `http://127.0.0.1:8000/health` **`HTTP 200`**); [`07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md`](./07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md) verified untouched (`SPECIFICATION_COMPLETE — IMPLEMENTATION_GATED`).
