# DENTRA Release Changelog — `feat/google-style-calendar-overlap`

**Branch:** `feat/google-style-calendar-overlap`  
**Base Branch:** `staging` (`80b72a1`)  
**Release Scope:** Google Calendar-style Overlap, Appointment Details/Modals Polish, Patient Package Lifecycle (`Cancel`/`Void`/`History`), Audit Remediation, and Release Evidence  
**Date:** 2026-12-04

---

## Included Commits

1. **`6944feb` — `feat(calendar): Google Calendar-style overlapping TimeGrid & mobile Day View`**
   - Configured FullCalendar v7 TimeGrid (`slotEventOverlap`, deterministic ordering, persisted start/end timestamps, extended operating hours, Open Time row).
   - Replaced Day View `+N more` collapsing with individual overlapping cards across simultaneous, partial, and nested intervals.
   - Added unit and component tests (`GoogleCalendarOverlap.test.tsx`, `AppointmentCalendar.test.tsx`).

2. **`7d2870b` — `feat(polish): package void/cancel lifecycle, clean white appointment sheet & pan-free mobile calendar`**
   - Database migration `2026_12_04_000002_add_lifecycle_audit_columns_to_patient_packages_table.php`: adds nullable audit columns `cancelled_at`, `cancelled_by_user_id`, `cancellation_reason`, `voided_at`, `voided_by_user_id`, `void_reason`.
   - Domain & controller lifecycle endpoints: `PatientPackageLifecycleService`, `PatientPackageController` (`index`, `cancel`, `void`), `RecordPackagePaymentAction` (blocks `COMPLETED`, `CANCELLED`, `VOIDED`, `EXPIRED`), `PatientFinancialSummaryService` (excludes `CANCELLED`, `VOIDED`, `EXPIRED` from collectible balances), `PatientProfileService`, `AuditTrailController`, and `routes/web.php`.
   - Redesigned `AppointmentQuickView.tsx` into a seamless white drawer/bottom sheet with grouped actions and preserved Details + Billing & Payments tabs.
   - Refined pan-free mobile Day View for `1–5` overlapping columns plus the mobile Overlap Cluster Inspector bottom sheet (`ClinicCalendar.tsx`, `AppointmentEvent.tsx`, `clinic-calendar.css`, `Calendar.tsx`).

3. **`5e6fd1b` — `style(packages): refine mobile/desktop typography, non-wrapping buttons & formatted dates`**
   - Improved `PatientPackageTab.tsx` mobile/desktop tabular numerals, non-wrapping action buttons, 2x2 mobile summary cards, and readable date formatting.

4. **`728e9a9` — `style(appointments): remove decorative icons from Create and Reschedule modals`**
   - Unified the Create/Reschedule modal mobile handle & white header and removed decorative header, lock/unlock, link, and schedule-tab icons (`CreateAppointmentModal.tsx`).

5. **Final Release Audit & Remediation Commit (`release(calendar): finalize Google-style overlap and package lifecycle`)**
   - `EnrollPatientPackageAction.php`: populates structured cancellation audit columns (`cancelled_at`, `cancelled_by_user_id`, `cancellation_reason`) when superseding an active package (`replace_active: true`).
   - `PatientPackageController.php`: consolidates `recordPayment()` authorization & branch checks onto shared `authorizePackageMutation()` (`findOrFail` + fail-closed `404`/`403`).
   - `PatientPackageTab.tsx`: adds `getPaymentStatusBadgeClasses()` for `voided`/`draft` payment badges, outside-click & Escape dismissal on `More Actions`, and `useCallback` + `onActivePackageChangeRef` stability.
   - `AppointmentQuickView.tsx`: guards Cancel/No-Show confirmation backdrop clicks while `isSubmitting` is active.
   - `PatientPackageLifecycleTest.php`: adds regression test `test_package_replacement_populates_structured_cancellation_audit_columns`.
   - `docs/release-readiness/FINAL-ENGINEERING-AUDIT.md`, `docs/release-readiness/RELEASE-CHANGELOG.md`, and `docs/release-readiness/evidence/*`: verified test reports, baseline failure proof, deployment instructions, and multi-viewport Playwright Chromium evidence.

---

## Operator Deployment Notes (When Merging to `staging`)

1. Pull merged `staging` code onto target staging host.
2. Run additive migration:
   ```bash
   php artisan migrate --force
   ```
   Verify `2026_12_04_000002_add_lifecycle_audit_columns_to_patient_packages_table` ran cleanly.
3. Build frontend assets (if not prebuilt in container image) and clear Laravel caches (`php artisan optimize:clear` / `view:cache` / `route:cache`).
4. Post-deploy smoke checks: Calendar Day/Week views (`1–5` concurrent events), Create & Reschedule Appointment, QuickView Check-In/Cancel, and Patient Package Enroll -> Payment -> Cancel/Void -> Audit History.
