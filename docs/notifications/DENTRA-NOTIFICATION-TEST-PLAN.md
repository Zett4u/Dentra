# DENTRA Notification Center & Action Center Test Plan

## Backend Automated Suite (PHPUnit on isolated `clinic_v2_phpunit_test` MySQL)
- `tests/Feature/Notification/NotificationAndActionCenterSecurityMatrixTest.php`:
  - Cross-tenant & colleague `404` uniform denial (Vectors #1, #3)
  - Active-branch isolation for list, read, count, even for `org_owner` (Vectors #2, #17)
  - Capability-gated Action Item claims (`403`), duplicate task deduplication (`1` row), concurrent `409 OPTIMISTIC_LOCK_CONFLICT` race, and invalid target reassignment rejection (`422`) (Vectors #4, #12, #13, #14)
  - Doctor reassignment visibility revocation + active SSE signal + task release while keeping `patient_availability_invitations` intact (Vector #5)
  - Staff suspension task release, `dentra:sse:revoke` publish, and `NotificationRecipientResolver` exclusion (Vectors #6, #10, #11, #19)
  - `SseReconciliationService` branch-scoped replay rejection (Vector #7)
  - Calendar deep-link recovery across rescheduled month changes, cancelled appointments, and wrong-branch unavailable notices (Vector #8)
  - Zero PHI in `sse_events.payload` & external phishing URL stripping (Vectors #9, #16)
  - Day 3 (`72h`) & Day 7 (`168h`) UTC escalation boundaries & stop conditions on `submitted` (Vector #15)
  - Subscription Read-Only (`EXPIRED`) compatibility for `/read` vs `403` for `/action-items/*/claim`, `user_notification_preferences` mute persistence, and dedicated `notifications` queue routing (Vectors #18, #20)
  - Constant O(1) query bound check across 15+ team members (`<= 15` queries total, zero N+1)
- `tests/Feature/Notification/NotificationRemediationQualificationTest.php`:
  - Outbox `publishImmediate` Redis failure/exception recovery without false `published_at`, Redis stream `XRANGE` + `XREVRANGE` replay past 211+ entries, server-authoritative `active_branch_id` pin, cursor `422` validation, `patient` `403`, and >max cursor `reconciliation_required`
  - Standard 7-day (`168h`) availability Day-7 `overdue` escalation + `expired` status transition cleanly under `lockForUpdate()`, plus clinical follow-up first-run `overdue` / clinic timezone scheduling
  - `ActionItem` `claim`/`release`/`reassign`/`show`/`assignable-staff` auth & edge-case boundaries (`org_owner`/`admin`/`branch_admin`/`users.manage`), `updateMember`/`assignStaffBranch(false)`/`revokeDentist`/`updateUserStatus` task release & `dentra:sse:revoke`, and doctor `patient.access_revoked`
  - `NotificationRecipientResolver` O(1) constant query count across 18 staff (`<= 15` queries, zero N+1)
  - Out-of-order `appointment.request_received` guard, nested `DB::transaction` `uq_notif_recipient_dedup` savepoint isolation, split billing payments (`paymentTransactionId`) + `billing.payment_reversed`, `no_show`/`rescheduled` task closures, `FollowUpCenterController::updateStatus` follow-up task closure, public availability double-submit lock, and deep-link controller notices
- Existing & Domain Regression Suites Executed: `Stage9NotificationsAndSubscriptionTest`, `tests/Feature/Runtime/*`, `AutomatedAppointmentReminderTest`, `Workstream3LifecycleAndEmailTest`, `RealtimeCalendarTest`, `SseGatewayAuthAndPublishTest`, `CapabilityResolverTest`, `FormalInvoicingAndPaymentTest`, `ClinicPackageAndEnrollmentTest`.
  *(Note: `VisitCompletionTest::test_complete_visit_creates_linked_follow_up_appointment` and `QueueAppointmentWorkflowCorrectionTest::test_encounter_completion_links_canonical_calendar_appointment_without_duplicates_and_blocks_double_complete` had pre-existing `addDays(7)` Sunday 2026-12-13 closed-branch failures unrelated to notifications.)*

## Frontend Automated Suite (Vitest + TypeScript + Vite)
- `PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/tsc --noEmit` & `./node_modules/.bin/vite build --outDir /tmp/dentra-vite-build --emptyOutDir` (`3,615` modules)
- Full Vitest suite (`61` files, `390` tests) including `resources/js/__tests__/NotificationAndActionCenter.test.tsx`, `Stage9UiShellRefinement.test.tsx`, `AppointmentCalendar.test.tsx`, `FollowUpCenterParityPhase4.test.tsx`.
- Live multi-browser Playwright E2E against a running local SSE + `notification_worker` compose stack remains pending staging rollout approval (not run locally or against staging).
