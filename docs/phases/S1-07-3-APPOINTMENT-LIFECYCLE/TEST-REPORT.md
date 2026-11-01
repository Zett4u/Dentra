# S1-07.3 Test Execution Report

## 1. Automated Test Battery Summary

| Test Suite | File / Scope | Tests | Assertions | Result | Duration |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Backend Lifecycle Suite** | `tests/Feature/Appointment/AppointmentLifecycleTest.php` | 20 | 55 | **PASS** | 10.15s |
| **Appointment Feature Battery** | `tests/Feature/Appointment/` | 104 | 325 | **PASS** | 33.61s |
| **Authentication Suite** | `tests/Feature/AuthenticationTest.php` | 10 | 45 | **PASS** | 11.42s |
| **TypeScript Typecheck** | `tsc --noEmit` | N/A | 0 errors | **PASS** | 2.10s |
| **Frontend Unit Battery (Vitest)** | `AppointmentCalendar.test.tsx` + suite | 25 | 25 | **PASS** | 5.57s |
| **End-to-End Suite (Playwright)** | `tests/e2e/appointment_lifecycle.spec.ts` | 1 | 14 steps | **PASS** | 12.9s |

---

## 2. Test Coverage Highlights
- **Multi-Tenant Isolation**: Verified cross-tenant status updates return 404; cross-branch updates return 403.
- **Subscription Enforcement**: Verified expired/read-only subscription returns 403 `SUBSCRIPTION_READ_ONLY`.
- **Optimistic Concurrency**: Confirmed mismatched `expected_revision` returns 409 `OPTIMISTIC_LOCK_CONFLICT`.
- **Time-Gated No-Show**: Future appointments and arrived walk-ins (`checked_in`) cannot be marked as no-show (returns 422).
- **Slot Release on Cancellation**: Verified dentist availability is immediately unblocked and available for rebooking upon appointment cancellation.
- **Real Forked Multi-Process Concurrency**: Real simultaneous processes against MySQL 8.4 verified row-level locking and transaction isolation during concurrent cancellation vs rescheduling.
- **Visual Artifacts Verified**:
  - `s1-07-3-quick-view-drawer.png`
  - `s1-07-3-cancel-modal.png`
  - `s1-07-3-cancelled-appointment.png`
  - `s1-07-3-responsive-1440px.png`
  - `s1-07-3-responsive-390px.png`
  - `built-week-desktop.png`
  - `built-day-desktop.png`
  - `built-week-mobile-390px.png`
