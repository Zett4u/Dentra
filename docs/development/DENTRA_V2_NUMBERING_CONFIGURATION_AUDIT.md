# DENTRA V2 — Numbering & Single Source of Truth Configuration Audit (P5)

**Branch:** `development/module-3`  
**Scope:** Sequence/numbering generators (`INV`, `PAY`, Chart Numbers, Queue Codes), timezone resolution, branch `operations_mode` overrides, and calendar/validation SSOT alignment.

## 1. Numbering Generators

| Generator | Mechanism | Concurrency Safety | Timezone / Prefix Fix Applied |
| --- | --- | --- | --- |
| `TenantSequenceService` (`INV-*`, `PAY-*`) | `insertOrIgnore` + `SELECT ... FOR UPDATE` | Atomic per-tenant/type/day row lock | Replaced hardcoded `'Asia/Manila'` with `$timezone` override or `ClinicTimezone::resolve(BranchContext::current()?->getBranch(), $tenantId)` |
| `ChartNumberService` (`[PREFIX-]YYYY-NNNNN`) | `SELECT ... FOR UPDATE` on `tenant_chart_sequences` | Atomic per-tenant lock; rollback-safe | Replaced UTC PHP `date('Y')` with tenant/branch-local year via `ClinicTimezone::resolve(...)` |
| `QueueNumberService` (`DR{id}-YYYYMMDD-NNN`, `WI-YYYYMMDD-NNN`) | `insertOrIgnore` + `lockForUpdate` | Atomic per-tenant/branch/prefix/date lock | Replaced `try { create } catch` (PostgreSQL transaction-abort risk) with idempotent `DB::table('queue_ticket_counters')->insertOrIgnore(...)` + `lockForUpdate()` |

## 2. Configuration & SSOT Corrections

1. **Validation & Schema Parity (`FrontendFoundationController.php`):**
   - Aligned `trigger_keyword` validation (`max:50`, previously `max:60`) with `varchar(50)` schema.
   - Aligned `workforce_code` validation (`max:40`, previously `max:64`) with `varchar(40)` schema.
   - Unified default `slot_duration_minutes` to `60` (previously `30` in schedule save vs `60` in scheduling).
2. **Branch `operations_mode` Override (`DentistProfile.php`):**
   - Added `resolveEffectiveOperationsMode()` checking branch `operations_mode` (`solo_practice` / `team_based`) before falling back to `tenant.operations_mode`, honored in both `isSoloPracticeAdminClinician()` and `verify()`.
3. **Inertia Branch Context Fallback (`HandleInertiaRequests.php`):**
   - Included `timezone` and `operations_mode` on `$availableBranches` and emitted `$fallbackBranch['timezone']` and `$fallbackBranch['operations_mode']` when no explicit branch cookie is active.
4. **Timezone Consistency (`PatientDoctorAssignmentService.php`, `ClinicCalendar.tsx`):**
   - Replaced hardcoded `'Asia/Manila'` in `assertNotInService` and `assertNoActiveFutureAppointments` with `resolveTodayForBranch(...)`.
   - Added configurable `slotMinTime`, `slotMaxTime`, `slotDuration`, `businessHoursStart`, and `businessHoursEnd` props to `ClinicCalendar.tsx` (preserving defaults when omitted).
