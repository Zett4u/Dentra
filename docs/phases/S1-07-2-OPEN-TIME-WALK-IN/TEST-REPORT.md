# S1-07.2 Open-Time Appointments & Walk-In Intake — Test Report & Verification Evidence

## 1. Executive Summary

All automated verification batteries for Phase **S1-07.2** passed with exit code `0` across unit, feature, regression, and end-to-end browser suites.

| Check | Tool / Engine | Exit Code | Result |
| :--- | :--- | :--- | :--- |
| **New Feature Tests** | PHPUnit 11 | `0` | **15 passed (39 assertions)** |
| **Full PHPUnit Regression** | PHPUnit 11 | `0` | **352 passed (1537 assertions)** |
| **Component & Vitest** | Vitest 5 | `0` | **24 passed (24 assertions)** |
| **Strict TypeScript** | `tsc --noEmit` | `0` | **0 errors** |
| **Code Linter** | ESLint 9 | `0` | **0 errors, 0 warnings** |
| **Production Build** | Vite 7 | `0` | **852 modules transformed, built in 4.87s** |
| **PHP Code Style** | Laravel Pint | `0` | **13 phase files inspected, 0 style issues** |
| **Playwright E2E Browser** | Playwright 1.64.1 | `0` | **1 passed (11.7s), 9 visual artifacts captured** |

---

## 2. Feature Test Matrix

### 2.1 Open-Time Appointments (`tests/Feature/Appointment/OpenTimeAppointmentTest.php`)
- `authorized receptionist can create open time appointment`: **PASS**
- `open time does not block hourly slot availability`: **PASS**
- `duplicate open time for same patient on same day rejected with 409`: **PASS**
- `cross tenant open time booking rejected with 404`: **PASS**
- `unverified dentist open time booking rejected with 422`: **PASS**
- `past date open time booking rejected with 422`: **PASS**
- `expired subscription blocks open time with 403`: **PASS**

### 2.2 Walk-In Intake (`tests/Feature/Appointment/WalkInIntakeTest.php`)
- `authorized receptionist can register walk in arrival`: **PASS**
- `walk in links to existing appointment for today if present`: **PASS**
- `duplicate walk in arrival rejected with 409`: **PASS**
- `idempotent walk in submission returns existing record`: **PASS**
- `cross tenant walk in rejected with 404`: **PASS**
- `cross branch walk in rejected with 403`: **PASS**
- `today endpoint returns active branch walk ins`: **PASS**
- `expired subscription blocks walk in with 403`: **PASS**

---

## 3. End-to-End Browser Screenshots Captured

The following synthetic verification artifacts were produced by `tests/e2e/open_time_and_walk_in.spec.ts`:
1. `s1-07-2-open-time-modal.png`: Create Appointment drawer in Open-Time Visit mode.
2. `s1-07-2-open-time-booked-success.png`: Calendar refresh with booking success alert banner.
3. `s1-07-2-walk-in-modal.png`: Create Appointment drawer in Front-Desk Walk-In Intake mode with live intake badge.
4. `s1-07-2-walk-in-success.png`: Walk-in registration success alert banner.
5. `s1-07-2-new-patient-registration-handoff.png`: Patient quick search filtering to empty state and displaying "+ Register New Patient" link.
6. `s1-07-2-mobile-320px.png`: Calendar layout on 320px small mobile screen.
7. `s1-07-2-mobile-390px.png`: Calendar layout on 390px medium mobile screen (iPhone 12/13/14).
8. `s1-07-2-tablet-768px.png`: Calendar layout on 768px tablet portrait viewport.
9. `s1-07-2-desktop-1440px.png`: Calendar layout on 1440px desktop viewport.
