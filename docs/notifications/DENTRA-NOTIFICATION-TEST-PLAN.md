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
- Existing Regression Suites Retained Clean: `Stage9NotificationsAndSubscriptionTest`, `tests/Feature/Runtime/*`, `AutomatedAppointmentReminderTest`, `Workstream3LifecycleAndEmailTest`, `RealtimeCalendarTest`, `SseGatewayAuthAndPublishTest`, `CapabilityResolverTest`.

## Frontend Automated Suite (Vitest + TypeScript + Vite)
- `npx tsc --noEmit` & `npm run build`
- `resources/js/__tests__/NotificationAndActionCenter.test.tsx` (NotificationBell filters/preview/links/click-through, quiet hours wrap, mute, important-only, catch-up sound suppression)
- `resources/js/__tests__/Stage9UiShellRefinement.test.tsx`, `AppointmentCalendar.test.tsx`, `FollowUpCenterParityPhase4.test.tsx`.
