# Follow-Up Center Finalization — Independent Code & Architecture Review

**Document Reference:** `docs/quality-control/followup-finalization/06-independent-review.md`  
**Reviewer:** Independent QA Engineer (`followup-qa-engineer`)  
**Review Date:** November 20, 2026  
**Scope:** Independent cross-layer audit of backend controllers, domain services, migrations, routes, React/Inertia components, TypeScript strictness, security boundaries, and legacy parity.  

---

## 1. Review Methodology

Rather than relying on self-reported unit test summaries, the Independent QA Engineer performed a full cross-layer contract audit reading backend controllers, Laravel FormRequests, Eloquent models, transactional email services, and React/Inertia pages side-by-side, followed by live execution against Docker `dentra-web` (`http://127.0.0.1:8000`) and MySQL (`clinic_v2_testing`) in headless Chromium.

---

## 2. Independent Findings & Remediation Audit Trail

The initial review uncovered **9 concrete defects** (including 2 critical cross-layer contract mismatches, 3 high-severity runtime/validation bugs, and 1 broken TypeScript gate) that were hidden by mocked `fetch()` calls in frontend tests and JSON-only assertions in backend tests. Every blocking defect was returned to `followup-impl-be` and `followup-impl-fe`, patched, and independently re-verified.

| Defect ID | Severity | Layer | Finding Summary | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-FUP-01** | **CRITICAL** | FE/BE Contract | `PublicAvailabilityController::show()` passed `{ viewState, status, invitation: { patientFirstName, rawToken, isSubmitted, ... } }`, whereas `Public/PatientAvailability.tsx` read `{ state, token, patientName }` with default `state = 'active'`. Expired, revoked, invalid, and already-submitted portal links rendered the active submission form instead of error/completed states, and valid links showed `"Hi, Valued Patient!"`. | **FIXED & VERIFIED** in live Chromium (valid greeting `"Hi, Crisostomo!"`, submitted reload `"Already Submitted"`, expired `"Link Expired"`, invalid `"Invalid Link"`). |
| **DEF-FUP-02** | **CRITICAL** | FE/BE Contract | `FollowUpCenterController::getAvailabilityRequest()` wrapped payload in `{ success: true, invitation: {...} }`, while `AvailabilityReviewDrawer.tsx` read `parsed.data?.data \|\| parsed.data`. Furthermore, `Index.tsx` omitted availability slot fields in `initialData` and gated mobile `Review Availability` on `row.id > 0` (excluding standalone `-patient_id` rows). Opening the drawer rendered zero slots. | **FIXED & VERIFIED** in live Chromium (`AvailabilityReviewDrawer` displays Today Morning, Future Preferred Date, Patient Note, and Dismiss Request). |
| **DEF-FUP-03** | **HIGH** | Backend SQL | `FollowUpCenterController::isPatientAssignedToDoctor()` queried non-existent column `patient_visits.treating_doctor_user_id` instead of `treating_doctor_id` / `doctor_id`. Previous PHPUnit test placed the target patient in Branch A2, causing `isPatientAccessibleInBranch()` to return 403 before reaching the broken SQL query; same-branch cross-doctor access crashed with HTTP 500 `SQLSTATE[42S22]`. | **FIXED & VERIFIED** via PHPUnit (`test_same_branch_doctor_isolation_and_resend_idempotency_and_debtor_availability`) and live browser fetch (`403 FORBIDDEN_HORIZONTAL_ACCESS`). |
| **DEF-FUP-04** | **HIGH** | Backend Email | `TransactionalEmailService::dispatchAvailabilityInvitationEmail()` generated a minute-bucket `idempotency_key` (`YmdHi`) and called `NotificationDelivery::create()` without checking existing records, causing HTTP 500 `SQLSTATE[23000]` unique constraint violation on same-minute resend. | **FIXED & VERIFIED** in live Chromium (two consecutive invites within 1 second both returned HTTP `200`). |
| **DEF-FUP-05** | **HIGH** | FE/BE Validation | `FollowUp/Index.tsx` sent `scheduling_type: 'fixed_slot'` + `scheduled_start_at`/`scheduled_end_at` to `POST /app/appointments` and `PATCH /app/appointments/{id}/reschedule`, and `reason` to `POST /app/appointments/{id}/cancel`. Backend FormRequests require `scheduling_type: 'fixed_one_hour' \| 'open_time'` + `selected_slot: 'HH:mm'` and `cancellation_reason: 'patient_request'`. | **FIXED & VERIFIED** in live Chromium (booking from `AvailabilityReviewDrawer` returned `HTTP 200 Appointment rescheduled successfully.` and correctly returned `HTTP 409` on slot overlap). |
| **DEF-FUP-06** | **MEDIUM** | TypeScript Gate | `pnpm tsc --noEmit` exited with code 2 due to unused `import React from 'react';` in `resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx:1`. | **FIXED & VERIFIED** (`pnpm tsc --noEmit` exits 0 with 0 errors). |
| **DEF-FUP-07** | **MEDIUM** | Backend Logic | `FollowUpCenterController::bulkSendPaymentReminders()` merged positive `appointment_ids` directly into `$inputPatientIds` via `abs((int)$id)`, risking cross-patient targeting if an appointment ID collided with another debtor's `patient_id`. | **FIXED & VERIFIED** (resolves positive `appointment_ids` via `Appointment::pluck('patient_id')`, negative IDs via `abs()`). |
| **DEF-FUP-08** | **MEDIUM** | Backend Scope | Locked doctor `emailDeliveriesQuery` excluded `resource_type = 'patient'` deliveries (`billing.payment_reminder`, `appointment.availability_invitation`); debtor-only rows omitted `ready_to_schedule` / `availability_*` flags, hiding debtors who submitted availability. | **FIXED & VERIFIED** via `Slice6FollowUpCenterParityTest` & live Email Delivery Log inspection. |
| **DEF-FUP-09** | **MEDIUM** | Frontend UI | Desktop `inactive` row menu suppressed `Send Reminder` when `!hasBalance` was false (inactive patients who also owed a balance lost the invite action); Date Filter remained visible on `ready_to_schedule` despite backend bypass. | **FIXED & VERIFIED** in live Chromium (`followup-date-filter` count = 0 on `inactive`, `with_balance`, and `ready_to_schedule`). |

---

## 3. Non-Blocking Observations (Tracked for Future Polish)

1. **COSMETIC-01 (Low — Post-Submit Success Subtitle on Public Portal):** In `resources/js/Pages/Public/PatientAvailability.tsx`, after submitting availability, the `"Thank You!"` view renders `{message || 'We have received your schedule preferences...'}`. Because `PublicAvailabilityController::show()` passes `message: 'Please select your preferred visit times below.'` on initial load, the client-side post-submit state displays that initial prompt line above the `"What happens next?"` card instead of the POST response's `parsed.data.message` (`"Thank you! Your availability has been submitted..."`). Observed in `screenshots/07-public-portal-submitted.png`. Non-blocking; submission succeeds and persists cleanly.
2. **ENHANCEMENT-01 (Low — `retryEmailDelivery` for `resource_type = 'patient'`):** `FollowUpCenterController::retryEmailDelivery()` explicitly handles `appointment` and `clinical_follow_up` resources; retrying a `patient`-scoped delivery (`billing.payment_reminder` / `appointment.availability_invitation`) from Part C returns 200 without re-dispatching a new job. Staff can still re-trigger directly from the `With Balance` or `Inactive / Missed` tabs.
3. **ENHANCEMENT-02 (Low — `markReviewed` / `used_at` Stamp on Drawer Schedule):** Scheduling from `AvailabilityReviewDrawer` creates/reschedules the appointment cleanly (which automatically excludes the patient from `ready_to_schedule` via the active-upcoming-appointment check), though explicitly stamping `reviewed_at`/`used_at` on `patient_availability_invitations` would further enrich historical reporting.
4. **DEFERRED-01 (`GAP-09` SSE Auto-Sync):** Follow-Up Center relies on Inertia partial reload (`router.reload`) after user mutations rather than subscribing to `/app/calendar/stream`.

---

## 4. Security, Privacy & Multi-Tenant Architecture Verdict

- **Multi-Tenant & Branch Isolation:** Confirmed strict `tenant_id` and `branch_id` scoping across `patient_availability_invitations`, `appointments`, `invoices`, `patient_packages`, `clinical_follow_ups`, and `notification_deliveries`. Cross-branch access returns `403` / `404`.
- **Practitioner Isolation (`SEC-S6-05` / `SEC-S7-P1-07`):** Verified non-supervising doctors are locked to their own scope in both read queries and mutation endpoints, returning `403 FORBIDDEN_HORIZONTAL_ACCESS` on same-branch cross-doctor targets.
- **Zero-PHI Public Portal:** Raw 64-char hex tokens are never persisted (SHA-256 hash stored in `token_hash`). Public portal exposes only clinic/branch name and patient first name, with rate limiting (`throttle:30,1` GET, `throttle:10,1` POST) and safe `TenantContext` teardown in `finally`.
- **Read-Only Subscription Tier Enforcement:** Verified all 9 Follow-Up mutation endpoints return `403 SUBSCRIPTION_EXPIRED_READ_ONLY` with zero DB writes when subscription is expired.
- **Audit Trail:** All mutations write attributable records to `security_audit_events` (`followup.availability_invited`, `availability.submitted`, `followup.availability_cancelled`, `followup.payment_reminder_sent`, `followup.bulk_resend_confirmations`, `followup.bulk_send_reminders`, `followup.bulk_send_invites`, `followup.bulk_send_payment_reminders`).

**Independent Review Verdict:** **APPROVED FOR LOCAL ACCEPTANCE** (all Critical, High, and Medium defects remediated and re-verified; 4 low-severity polish/enhancement items documented).
