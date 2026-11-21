# 08 — Timezone Root Cause and Fix

## 1. End-to-End Audit & Measured Environment State
- **Laravel / PHP Timezone**: `config('app.timezone') = 'UTC'`, `date_default_timezone_get() = 'UTC'`.
- **MySQL Session & Global Timezone**: `@@global.time_zone = SYSTEM`, `@@session.time_zone = SYSTEM`, `NOW() === UTC_TIMESTAMP()` (UTC).
- **Configured Clinic Timezone**: `tenants.timezone = 'Asia/Manila'` (`GMT+8`).
- **Database Column Types**:
  - `queue_tickets`: `check_in_time` (`DATETIME`), `started_at` (`DATETIME`), `completed_time` (`DATETIME`), `created_at` (`TIMESTAMP`).
  - `patient_visits`: `started_at` (`DATETIME`), `completed_at` (`DATETIME`), `created_at` (`TIMESTAMP`).
  - `appointments`: `appointment_day` (`DATE`), `scheduled_start_at` (`DATETIME`), `scheduled_end_at` (`DATETIME`), `created_at` (`TIMESTAMP`).
  - `walk_in_intakes`: `arrival_day` (`DATE`), `arrived_at` (`DATETIME`), `created_at` (`TIMESTAMP`).
  - `security_audit_events`: `occurred_at` (`TIMESTAMP`), `created_at` (`TIMESTAMP`).

## 2. Exact Root Causes Identified
1. **Unconverted UTC Instants Formatted Directly as Display Strings**:
   - When Reception admitted a walk-in or checked in an appointment (`POST /app/queue/tickets` -> `CheckInQueueTicketAction`), the action persisted `'check_in_time' => now()` (which is **UTC**, e.g. `04:50:00` when local Manila time is `12:50:00 PM`) while setting `'queue_date' => CarbonImmutable::now($timezone)->toDateString()` (`2026-11-21`).
   - Similarly, `CallQueuePatientAction`, `ClaimNextQueuePatientAction`, `CompleteClinicalEncounterAction`, `RecordInvoicePaymentAction`, and `SecurityAuditService` persist absolute operational timestamps (`started_at`, `completed_time`, `completed_at`, `recorded_at`, `issued_at`, `finalized_at`, `occurred_at`, `created_at`) in **UTC**.
   - However, when `StaffDashboardController`, `DoctorCommandCenterController`, `PublicQueueDisplayController`, `MobileHomeController`, `FollowUpCenterController`, `LedgerEditLogPresenter`, and `ClinicalReceiptMail` read those `Carbon` instances back from Eloquent (hydrated in `config('app.timezone') = 'UTC'`), they called `->format('h:i A')` **without calling `->setTimezone($timezone)`**.
   - As a result, a walk-in admitted at `12:50 PM` (`Asia/Manila`, UTC+8) was stored as `2026-11-21 04:50:00` UTC and rendered directly as **`Arrived 04:50 AM`** (8 hours behind).
2. **Branch Timezone Fallback Gap (`app/Models/Branch.php`)**:
   - `Branch::getTimezone()` returned `$this->timezone ?? 'Asia/Manila'`, but the `branches` table has no standalone `timezone` column, so it ignored `operating_hours['timezone']` and the clinic's configured `tenants.timezone`.
3. **Clinic-Local Wall-Clock Datetimes Tagged with False UTC `+00:00` in Two Endpoints**:
   - `appointments.scheduled_start_at` and `scheduled_end_at` are stored as branch-local wall-clock `DATETIME` strings (`Carbon::parse("{$appointmentDay} {$selectedSlot}", $timezone)->format('Y-m-d H:i:s')`). In `InitializeClinicalEncounterAction` and `MobileHomeController`, calling `$appt->scheduled_start_at?->toIso8601String()` tagged those branch-local numerals as `+00:00` (`UTC`).
4. **Frontend Browser-Timezone Reliance**:
   - `Staff/Dashboard.tsx` (thermal slip time), `Admin/AuditLogs.tsx`, `Billing/Index.tsx`, `Billing/InvoiceShow.tsx`, and `BirOfficialReceiptDocument.tsx` called `new Date(...).toLocaleString()` without passing `{ timeZone: clinicTimezone }`.

## 3. Canonical Fix Implemented
1. **`App\Support\ClinicTimezone` (`app/Support/ClinicTimezone.php`)**:
   - `ClinicTimezone::resolve(?Branch $branch, ?int $tenantId)`: Resolves the authoritative IANA timezone using the approved hierarchy:
     1. Selected branch's configured IANA timezone (`$branch->attributes['timezone']` or `$branch->operating_hours['timezone']`)
     2. Active clinic / tenant configured IANA timezone (`tenants.timezone`)
     3. `'Asia/Manila'`
   - `ClinicTimezone::formatInstant(?DateTimeInterface $utcInstant, string $format, ?string $timezone)`: Converts a UTC instant once into the clinic IANA timezone and formats it.
   - `ClinicTimezone::toIso8601(?DateTimeInterface $utcInstant, ?string $timezone)`: Converts a UTC instant into an ISO-8601 string carrying the clinic offset (e.g. `2026-11-21T12:50:00+08:00`).
   - `ClinicTimezone::wallClockToIso8601($wallClock, ?string $timezone)`: Interprets a branch-local wall-clock `DATETIME` in the branch timezone without shifting its hour numerals, returning ISO-8601 with the branch offset.
2. **Updated Backend Controllers & Services**:
   - `StaffDashboardController`, `DoctorCommandCenterController`, `PublicQueueDisplayController`, `MobileHomeController`, `FollowUpCenterController`, `AppointmentCalendarController`, `BillingInvoiceController`, `AuditTrailController`, `QueueTicketController`, `InitializeClinicalEncounterAction`, `LedgerEditLogPresenter`, `ClinicAdminWorkspaceService`, and `ClinicalReceiptMail`.
3. **Frontend Authoritative Timezone Utility (`resources/js/lib/clinicTimezone.ts`)**:
   - `resolveClinicTimezone`, `formatClinicDateTime`, `formatClinicTime`, and `formatClinicDate` use `Intl.DateTimeFormat('en-US', { ..., timeZone })` with the branch/tenant IANA timezone and keep date-only (`YYYY-MM-DD`) values separate from UTC timestamps.
4. **No Historical Timestamp Mutation**:
   - Verified that existing `queue_tickets` and `patient_visits` rows in the database are already stored in UTC (`check_in_time === created_at` in UTC). Converting on read fixes both existing rows (`04:50:00 UTC -> 12:50 PM`, `02:14:26 UTC -> 10:14 AM`) and new walk-ins immediately without altering historical database records.
