# Follow-Up Center Finalization — Functional Test Results

**Document Reference:** `docs/quality-control/followup-finalization/07-functional-test-results.md`  
**Executed By:** Independent QA Engineer (`followup-qa-engineer`)  
**Environment:** Local Docker stack (`dentra-web` @ `http://127.0.0.1:8000`, MySQL `dentra-s0-mysql`, Redis `dentra-s0-redis`)  
**Branch / SHA:** `feat/ws1-019-role3-doctor-dcc-finalization` (above `7bea5f9`)  
**Execution Date:** November 20, 2026 (15:37–15:42 +08:00)  

---

## 1. Automated Gate Summary

| Gate | Command Executed | Result | Metrics / Notes |
| :--- | :--- | :--- | :--- |
| **Backend Follow-Up Parity Suite** | `docker exec dentra-web php artisan test tests/Feature/Notification/Slice6FollowUpCenterParityTest.php` | **PASS** | **10 passed, 123 assertions** (included in combined run below) |
| **Backend Appointment Suite + Follow-Up Combined** | `docker exec dentra-web php artisan test tests/Feature/Notification/Slice6FollowUpCenterParityTest.php tests/Feature/Appointment` | **PASS** | **139 passed, 635 assertions**, 0 failures, `53.48s` |
| **TypeScript Static Type Check** | `pnpm tsc --noEmit` | **PASS** | Exit code `0`, **0 errors** (failed on initial audit with `TS6133`, fixed in `DEF-FUP-06`) |
| **Frontend Unit & Component Suite** | `pnpm test` (`vitest run`) | **PASS** | **20/20 test files passed, 145/145 tests passed** (incl. 7/7 in `FollowUpCenterParityPhase4.test.tsx`) |
| **Production Asset Build** | `pnpm build` (`vite build`) | **PASS** | Exit code `0`, built in `8.20s` (emitted `AvailabilityReviewDrawer`, `PatientAvailability`, `FollowUp/Index` bundles cleanly) |
| **Live Headless Chromium E2E + DB Audit** | `qa_followup_full_verify.mjs` against `http://127.0.0.1:8000` | **PASS** | **26/26 assertions passed**, `0` console errors, `0` page errors, `0` HTTP 5xx |

---

## 2. Backend Feature Test Matrix (`Slice6FollowUpCenterParityTest.php`)

All 10 feature test methods executed against MySQL (`clinic_v2_phpunit_test`) and passed:

| # | Test Case | Verified Scope | Outcome |
| :--- | :--- | :--- | :--- |
| 1 | `test_def_s6_01_membership_role_and_branch_isolation_enforced` | Active `TenantMembership` & `BranchMembership` role resolution; cross-branch `NotificationDelivery` retry returns `404`; doctor patient list scoping | **PASS** |
| 2 | `test_legacy_6_tabs_clinical_followups_and_bulk_resend_parity` | 6 legacy tab counts, `confirm_bulk: true` validation (`422`), 60s token cooldown suppression, missing-email skip tracking, audit logs, recall reminders, mandatory cancel reason | **PASS** |
| 3 | `test_expired_subscription_blocks_all_followup_mutations` | Read returns `200` with `isReadOnly: true`; all 9 mutation endpoints (`store`, `updateStatus`, `remind`, `bulk-resend`, `invite-patient`, `payment-remind`, `bulk-remind`, `bulk-invite`, `bulk-payment-reminders`) return `403 SUBSCRIPTION_EXPIRED_READ_ONLY` with zero DB changes | **PASS** |
| 4 | `test_handoff_doctor_with_visit_or_queue_ticket_can_access_treated_patient_for_followup` | Substitute-dentist `QueueTicket` / `PatientVisit` handoff grants clinical follow-up access while isolating unrelated patients | **PASS** |
| 5 | `test_patient_availability_invitation_lifecycle_and_public_portal` | Invite creation with SHA-256 `token_hash` & 7-day TTL, invalid token `404`, valid public view (zero PHI), public submit -> `submitted`, staff GET details, cancel -> `410 TOKEN_REVOKED` | **PASS** |
| 6 | `test_ready_to_schedule_tab_queries_real_availability_and_excludes_scheduled` | Submitted availability appears in `ready_to_schedule`; booking an upcoming confirmed appointment automatically removes patient from `ready_to_schedule` | **PASS** |
| 7 | `test_send_payment_reminder_and_daily_deduplication` | Zero-balance rejected with `422 NO_OUTSTANDING_BALANCE`; unpaid invoice dispatches `billing.payment_reminder`; same-day repeat returns same `delivery_id` (1 DB row) | **PASS** |
| 8 | `test_multi_tab_bulk_operations` | `bulk-remind` (2 sent, immediate retry 2 skipped), `bulk-invite` (1 sent), `bulk-payment-reminders` (1 sent) | **PASS** |
| 9 | `test_doctor_practitioner_scoping_on_availability_and_payment_reminders` | Cross-branch doctor invite and payment reminder blocked with `403` | **PASS** |
| 10 | `test_same_branch_doctor_isolation_and_resend_idempotency_and_debtor_availability` | Regression test for `DEF-FUP-03` (same-branch cross-doctor `403`, no SQL 500), `DEF-FUP-04` (same-minute invite resend idempotent `200`), `DEF-FUP-07` (bulk payment ID resolution), `DEF-FUP-08` (debtor-only submitted availability in `ready_to_schedule` + locked doctor patient deliveries) | **PASS** |

Zero regressions across `tests/Feature/Appointment` (**129 passed, 512 assertions** across `AppointmentConfirmationLoopTest`, `AppointmentLifecycleTest`, `AppointmentSchedulingTest`, `AutomatedAppointmentReminderTest`, `ConcurrentSchedulingSafetyTest`, `OpenTimeSchedulingTest`, `RealtimeCalendarTest`, `Slice2CalendarParityTest`, `WalkInIntakeTest`).

---

## 3. Live Browser, API & Database E2E Matrix (26/26 Passed)

Executed in headless Chromium (`1440x900` desktop, `430x932` guest portal, `390x844` mobile) against `http://127.0.0.1:8000` with synthetic fixtures (`Clinic A` Pro Active + `Clinic B` Expired Read-Only):

| # | Live Functional Check | Observed HTTP / UI / DB Outcome | Result |
| :--- | :--- | :--- | :--- |
| 1 | All 6 legacy tabs rendered | `all`, `pending_confirmation`, `confirmed`, `inactive`, `with_balance`, `ready_to_schedule` visible with accurate badge counts | **PASS** |
| 2 | Date filter visible on Pending tab | `[data-testid="followup-date-filter"]` visible | **PASS** |
| 3 | Confirmed tab dynamic bulk CTA | Button text updates to `Bulk Send Appointment Reminders` | **PASS** |
| 4 | Confirmed row `Remind` action | `POST /app/appointments/{id}/remind` → **HTTP 200**, logs `appointment.reminder` delivery | **PASS** |
| 5 | Date filter suppressed on Inactive tab | `[data-testid="followup-date-filter"]` count = `0` | **PASS** |
| 6 | Inactive tab dynamic bulk CTA | Button text updates to `Bulk Send Availability Invites` | **PASS** |
| 7 | Inactive row `Send Reminder` (invite) | `POST /app/follow-ups/invite-patient` → **HTTP 200** with raw token URL | **PASS** |
| 8 | Same-minute resend idempotency (`DEF-FUP-04`) | Second `POST /app/follow-ups/invite-patient` within 1s → **HTTP 200** (prior invitation revoked, no SQLSTATE 23000) | **PASS** |
| 9 | Date filter suppressed on With Balance tab | `[data-testid="followup-date-filter"]` count = `0` | **PASS** |
| 10 | With Balance tab dynamic bulk CTA | Button text updates to `Bulk Send Payment Reminders` | **PASS** |
| 11 | Negative-ID debtor row `Send` action | `POST /app/follow-ups/payment-remind` for `id = -4` (`patient_id = 4`) → **HTTP 200**, `delivery_id = 9` | **PASS** |
| 12 | Public portal valid token (unauthenticated) | Renders form with zero-PHI greeting `"Hi, Crisostomo!"` | **PASS** |
| 13 | Public portal form submission | `POST /portal/availability/{token}` with Today Morning + Future Date + Notes → **HTTP 200**, success card shown | **PASS** |
| 14 | Public portal reload after submission | Renders `"Already Submitted"` view (`DEF-FUP-01`) | **PASS** |
| 15 | Public portal expired token | Renders `"Link Expired"` state (`DEF-FUP-01`) | **PASS** |
| 16 | Public portal invalid token | Renders `"Invalid Link"` state (`DEF-FUP-01`) | **PASS** |
| 17 | Date filter suppressed on Ready to Schedule tab | `[data-testid="followup-date-filter"]` count = `0` | **PASS** |
| 18 | Submitted patient appears in Ready to Schedule | `Ibarra, Crisostomo` visible on `ready_to_schedule` tab | **PASS** |
| 19 | `AvailabilityReviewDrawer` slot & note display | Renders 2 interactive slot cards (Today Morning + `Sat, Nov 21 · Flexible`) + patient note (`DEF-FUP-02`) | **PASS** |
| 20 | `AvailabilityReviewDrawer` slot selection | Clicking slot updates footer banner to `Selected: Sat, Nov 21 · Flexible` | **PASS** |
| 21 | Schedule Appointment from drawer (`DEF-FUP-05`) | Clicking `Schedule Appointment` → **HTTP 200** `"Appointment rescheduled successfully."` (also verified **HTTP 409** collision rejection when slot overlapped another appointment) | **PASS** |
| 22 | Email Delivery Log (Part C) | Displays `billing.payment_reminder`, `appointment.availability_invitation`, and `appointment.reminder` rows | **PASS** |
| 23 | Mobile `390x844` responsive check | Zero horizontal overflow (`overflowX = 0px`) | **PASS** |
| 24 | Locked doctor same-branch horizontal isolation (`DEF-FUP-03`) | `dev.doctor@dentra.local` inviting `dev.doctor2`'s same-branch patient → **HTTP 403** `FORBIDDEN_HORIZONTAL_ACCESS` | **PASS** |
| 25 | Authenticated JSON `/app/follow-ups` | Responds **HTTP 200** with full tab/clinical/delivery payload | **PASS** |
| 26 | Independent MySQL database verification | Confirmed `patient_availability_invitations` (`submitted`, `today_morning=true`, `revoked_at` on superseded invite, `expired` on past-TTL invite), 3 `notification_deliveries`, and 10 `security_audit_events` rows | **PASS** |

---

## 4. Console & Network Cleanliness

- **Browser Console Errors:** `0` (`[]`)
- **Uncaught Page Exceptions:** `0` (`[]`)
- **HTTP 5xx Server Responses:** `0` (`[]`)
