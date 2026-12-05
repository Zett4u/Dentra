# DENTRA Patient Registration & Email Reliability Report

**Date:** 2026-12-05 · **Branch:** `feat/patient-registration-birth-year-occupation` (based on `staging` @ `654c7d9`)  
**Scope:** Local implementation & verification only — **zero live DB migrations, zero live env edits, zero deploys, no push/merge.**

---

## 1. Executive Summary
- **Patient Registration & Profile (`PASS` locally):** Added support for family-shared patient email/phone (`uq_patients_tenant_email_hmac` dropped via new forward migration while retaining `idx_patients_tenant_email_hmac`), `birth_year` integer column with dynamic `estimated_age = current_year - birth_year`, and free-text `occupation` (`max:150`). Historical `dob` records remain intact with backward-compatible fallback.
- **Email Delivery (`FAIL` on live `clinicstaging.xoftwarex.com` due to Dokploy env):** Application, queue worker, and SMTP settings are intact, but Dokploy's generated `.../code/.env` is missing `MAIL_ALLOWED_RECIPIENTS` (present only in the unused parent `.env`). `AppServiceProvider`'s staging safelist cancels every SMTP email when the allowlist is empty (`41` `failed_terminal` deliveries logged).

---

## 2. Current Patient Registration Architecture (`PASS`)
- `StorePatientRequest` / `UpdatePatientRequest` → `PatientDuplicateDetector` → `RegisterPatientAction` / `UpdatePatientAction` → `Patient` (`BelongsToTenant`, AES-256-GCM PII + HMAC-SHA256 blind indexes) → `PatientProfileService` / `PatientDirectoryService` → `RegistryShell.tsx`, `EditPatientDrawer.tsx`, `PersistentPatientHeader.tsx`.

## 3. Existing Database Constraints (`PASS`)
- `2026_01_01_000012_create_patients_table.php` enforced `uq_patients_tenant_email_hmac` (`UNIQUE (tenant_id, email_lookup_hmac)`), while `phone_lookup_hmac` had only non-unique `idx_patients_tenant_phone_hmac`, and `dob`/`phone_ciphertext` were already nullable.
- Staff/doctor `users.email_lookup_hmac` retains `uq_email_lookup_hmac` (unchanged).

## 4. Shared Email & Phone Implementation (`PASS`)
- Dropped `uq_patients_tenant_email_hmac` in new forward migration (retaining non-unique `idx_patients_tenant_email_hmac`).
- Removed `DUPLICATE_PATIENT_EMAIL` hard block and phone-only soft duplicate block in `PatientDuplicateDetector`; preserved `RESERVED_CLINIC_EMAIL` (blocks patient emails colliding with staff/doctor `User` accounts).
- Made `email` and `phone` optional (`nullable`) in `StorePatientRequest`, `UpdatePatientRequest`, `RegisterPatientAction`, `UpdatePatientAction`, `RegistryShell.tsx`, and `EditPatientDrawer.tsx`.

## 5. Birth-Year Implementation (`PASS`)
- Added nullable `unsignedSmallInteger('birth_year')` + `idx_patients_tenant_birth_year` on `patients`.
- Validated `1900 <= birth_year <= current_year` (`required_without:dob` on create); never fabricates a full `dob` when only `birth_year` is supplied. Historical `dob` rows stay untouched.

## 6. Estimated Age Calculation (`PASS`)
- `Patient::effectiveBirthYear()` returns `$this->birth_year ?? $this->dob?->year`.
- `Patient::estimatedAge()` computes `max(0, now()->year - $year)` dynamically; labeled `Estimated age: X yrs` in `RegistryShell.tsx` and `PersistentPatientHeader.tsx`.

## 7. Occupation Implementation (`PASS`)
- Added nullable `string('occupation', 150)` on `patients`; validated free-text on frontend & backend, trimmed on write, displayed in profile header, and editable via `EditPatientDrawer` / `RegistryShell`.

## 8. Patient Registration UX Changes (`PASS`)
- `RegistryShell.tsx` & `EditPatientDrawer.tsx` now expose `Birth Year` (with live `Estimated age` hint), `Work / Occupation` (free text), optional shareable `Primary Mobile Phone` and `Email Address`, and clear inline errors; removed the `Intake Source` / `Intake Channel` dropdown from the UI (preserving backend `'walk_in'` default).
- Soft duplicate detection remains active on `first_name + last_name + (dob or birth_year)` for staff review without blocking families.

## 9. Email Configuration Audit (`PASS` config / `FAIL` live Dokploy safelist)
- Live `clinicstaging.xoftwarex.com` (`dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler`): `APP_ENV=staging`, `MAIL_MAILER=smtp`, `MAIL_HOST=mail5009.site4now.net`, `MAIL_PORT=587`, `MAIL_ENCRYPTION=tls`, `QUEUE_CONNECTION=redis`, credentials set, `MAIL_ALLOWED_RECIPIENTS=` (empty).

## 10. Exact Email Failure Cause (`PASS` root cause identified)
- **Confirmed root cause:** Dokploy generates `/etc/dokploy/compose/dentra-staging-cr3whh/code/.env` on every deploy without `MAIL_ALLOWED_RECIPIENTS` (the 2 test addresses exist only in the stale unused parent `.env`). `AppServiceProvider` cancels SMTP sends in `staging` when empty, marking `41` rows `failed_terminal` (`Outbound email blocked by staging recipient safelist.`).

## 11. Queue & SMTP Findings (`PASS` queue / `NOT VERIFIED` live SMTP auth)
- `dentra_staging_worker` runs `queue:work redis --queue=high,default,clinical,billing,notifications`; `failed_jobs=0`, all 5 Redis queues empty, 0 SMTP transport errors in logs. Live SMTP handshake/auth and inbox delivery remain `NOT VERIFIED` until `MAIL_ALLOWED_RECIPIENTS` is set in Dokploy.

## 12. Security & Privacy Assessment (`PASS`)
- Shared contact email/phone never merges patients, never creates/links `User` portal accounts, and never grants cross-patient access. Cross-tenant isolation (`404` on foreign patient update) and staff email reservation remain enforced.

## 13. Database Migration Details (`PASS`)
- New forward migration: `database/migrations/2026_12_05_000001_add_birth_year_occupation_and_shared_contacts_to_patients_table.php` (not executed against live clinic DB).

## 14. Tests Executed & Results
- `tsc --noEmit`: `0` errors (`TSC_OK`).
- `vite build`: passed (`12.08s`).
- `pint`: passed (`12` touched files + `UpdatePatientRequest.php` + `PatientRegistrationTest.php`).
- `PatientFamilyContactsBirthYearOccupationTest`: **4 passed (28 assertions), 0 failed** (after final edit).
- `PatientEditingAndDuplicateTest`: **22 passed (87 assertions), 0 failed**.
- `PatientRegistrationTest` & `PatientTenantIsolationTest`: **19/19 passed** within the prior batch (`22 passed` including `3` of `PatientFamilyContactsBirthYearOccupationTest` before the `TenantContext::set` fix).
- `tests/Feature/Notification`: `68` passed earlier in session (see `RBAC-EMAIL-RELIABILITY-REPORT.md`); no email code changed here.
- Playwright browser test on patient registration/edit UI: `NOT VERIFIED` in this pass.

## 15. Files Changed
- `database/migrations/2026_12_05_000001_add_birth_year_occupation_and_shared_contacts_to_patients_table.php`
- `app/Models/Patient.php`, `app/Http/Requests/StorePatientRequest.php`, `app/Http/Requests/UpdatePatientRequest.php`
- `app/Domains/Patient/Services/PatientDuplicateDetector.php`, `PatientDirectoryService.php`, `PatientProfileService.php`
- `app/Domains/Patient/Actions/RegisterPatientAction.php`, `UpdatePatientAction.php`
- `resources/js/types/inertia.ts`, `resources/js/Pages/Patients/RegistryShell.tsx`, `resources/js/Pages/Patients/Components/EditPatientDrawer.tsx`, `PersistentPatientHeader.tsx`
- `tests/Feature/Patient/PatientFamilyContactsBirthYearOccupationTest.php`, `PatientRegistrationTest.php`, `PatientEditingAndDuplicateTest.php`

## 16. Remaining Blockers
- **`BLOCKED` live email:** Add `MAIL_ALLOWED_RECIPIENTS=<authorized test mailboxes>` in Dokploy Environment UI and redeploy, then run one controlled test delivery.
- **`BLOCKED` live schema:** Pending explicit authorization to merge and run `php artisan migrate --force` on `clinicstaging.xoftwarex.com`.

## 17. Future Deployment Instructions (When Authorized)
1. Back up `dentra_staging` MySQL (`/root/backups/`).
2. Add `MAIL_ALLOWED_RECIPIENTS` in Dokploy Environment tab (if testing SMTP on `APP_ENV=staging`).
3. Merge approved branch, deploy, verify `migrate --force` adds `birth_year` & `occupation` and drops `uq_patients_tenant_email_hmac`.

## 18. Rollback Strategy
- `git revert` feature commit; `php artisan migrate:rollback --step=1` drops `birth_year`, `occupation`, and `idx_patients_tenant_birth_year` (`uq_patients_tenant_email_hmac` is intentionally not auto-restored if shared emails exist; DB backup covers full restore).
