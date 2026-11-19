# DENTRA V2 Quality Control: Database Integrity Audit (Stage 8 Baseline)

**Document ID:** `docs/quality-control/08-DATABASE-INTEGRITY-AUDIT.md`  
**Auditor:** `qc-be-db-sec-perf` (QC Permanent Swarm Agent 07 — Database Integrity & Relational Auditor)  
**Status:** `VERIFIED_COMPLETE`  
**Date:** November 19, 2026  
**Repository Working Copy:** `/home/zendrick/projects/Clinic`  
**Execution Context:** Strictly Read-Only Audit (0 DB records modified, 0 migrations executed)  

---

## 1. Executive Summary

This Database Integrity Audit inspects the complete relational schema, migration history, model relationships, composite indexing posture, and query concurrency controls of DENTRA V2. The audit confirms that the live database schema (76 migration files, all successfully executed through Batch 4) is robust, resilient, and fully capable of supporting the Stage 8 mobile application without requiring **ANY** destructive schema changes.

### Key Audit Highlights
1. **Migration Integrity:** All 76 migrations are in a `Ran` status. Batch 4 represents the latest performance optimization migration: [`2026_11_18_000001_add_stage6_performance_composite_indexes.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_11_18_000001_add_stage6_performance_composite_indexes.php).
2. **Zero Destructive Schema Changes:** Stage 8 is strictly an interface, interaction, gesture, and responsive viewport enhancement. **Zero new tables, column alterations, or column drops are required for Stage 8.**
3. **Composite Index Coverage:** Hot mobile query paths (calendar date ranges, queue status lookups, invoice status filtering, patient directory pagination, and follow-up aggregations) are fully covered by composite indexes.
4. **N+1 Risk Mitigation:** Core mobile endpoints (`dcc/summary`, `staff/dashboard`, `calendar/events`, `patients`, `billing`) utilize explicit relationship eager loading (`with(...)`) and query bounds (`limit(...)`). Recommendations are provided for async patient lookup scaling.

---

## 2. Migration & Schema Inventory Baseline

An inspection of `database/migrations/` and `php artisan migrate:status` confirms the active database state:

```text
Migration History (Summary):
- Batch 1: Migrations 2026_01_01_000001 through 2026_11_09_140000 (Core Foundation, EMR, Billing, Team, Crosswalks)
- Batch 2: 2026_11_10_120000_create_satellite_pairing_tables
- Batch 3: 2026_11_13_120000_create_platform_incidents_and_support_tickets_tables
- Batch 4: 2026_11_18_000001_add_stage6_performance_composite_indexes
Total Migration Files: 76 | Migrations Ran: 76 | Pending Migrations: 0
```

### Stage 6 Composite Performance Indexes (Verified in Production DB)
The migration [`2026_11_18_000001_add_stage6_performance_composite_indexes.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_11_18_000001_add_stage6_performance_composite_indexes.php) added the following indexes:

| Table | Index Identifier | Indexed Columns | Optimized Query Path |
| :--- | :--- | :--- | :--- |
| `notification_deliveries` | `idx_nd_tenant_res_type_id` | `(tenant_id, resource_type, resource_id, id)` | Follow-Up delivery status lookup per entity |
| `notification_deliveries` | `idx_nd_tenant_channel_branch_id` | `(tenant_id, channel, branch_id, id)` | Channel-specific delivery metrics by branch |
| `patient_visits` | `idx_visits_tenant_appt_status` | `(tenant_id, appointment_id, status)` | Fast appointment-to-visit resolution & locks |
| `invoices` | `idx_inv_tenant_branch_status_id` | `(tenant_id, branch_id, invoice_status, payment_status, id)` | Billing index query & revenue aggregations |
| `patient_packages` | `idx_pat_pkg_tenant_branch_status_id` | `(tenant_id, branch_id, status, id)` | Enrolled package balance filtering |
| `package_payments` | `idx_pkg_pay_tenant_invoice` | `(tenant_id, invoice_id)` | Invoice-linked package payment joins |
| `appointments` | `idx_appt_tenant_branch_status_day`| `(tenant_id, branch_id, status, appointment_day)` | Calendar agenda & day count queries |
| `visit_treatment_ledgers` | `idx_vtl_tenant_visit_del_sort` | `(tenant_id, visit_id, is_deleted, sort_order)` | Clinical ledger ordering & soft-delete filter |
| `payment_transactions` | `idx_pay_tx_tenant_reference` | `(tenant_id, reference_number)` | POS payment duplicate check & receipt lookup |

---

## 3. Query Concurrency & Lock Consistency Audit

Mobile applications frequently operate on unreliable mobile networks where latency spikes and double taps can trigger concurrent mutating operations. The database locking strategies across key business processes were audited:

### 1. Doctor Command Center Visit Claiming & Lock
In [`DoctorCommandCenterController.php:204-263`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/DoctorCommandCenterController.php#L204-L263), concurrent ticket claims utilize pessimistic row locking:
```php
DB::transaction(function () use ($tenantId, $branchId, $dentistUserId, $currentTicket, $effectiveAccess) {
    $lockedTicket = QueueTicket::where('tenant_id', $tenantId)
        ->where('branch_id', $branchId)
        ->where('id', $currentTicket->id)
        ->lockForUpdate()
        ->first();
    // ...
    $openVisit = PatientVisit::withoutGlobalScopes()
        ->where('tenant_id', $tenantId)
        ->where('branch_id', $branchId)
        ->where('patient_id', $lockedTicket->patient_id)
        ->whereIn('status', ['open', 'checked_in', 'in_progress'])
        ->latest('id')
        ->lockForUpdate()
        ->first();
    // ...
});
```
**Verdict:** **SECURE.** Prevents race conditions where two practitioners at the same branch could simultaneously claim the same patient or generate duplicate visits.

### 2. POS Multi-Tender Payment Concurrency & Idempotency
In [`RecordPaymentTransactionAction.php:75-115`](file:///home/zendrick/projects/Clinic/app/Domains/Billing/Actions/RecordPaymentTransactionAction.php#L75-L115):
```php
DB::transaction(function () use ($invoice, $user, $payload) {
    // Pessimistic invoice lock
    $lockedInvoice = Invoice::where('id', $invoice->id)->lockForUpdate()->first();
    
    // Idempotency check with wildcard escaping
    $idempotencyKey = ! empty($payload['idempotency_key']) ? trim((string) $payload['idempotency_key']) : null;
    if ($idempotencyKey !== null && $idempotencyKey !== '') {
        $escapedKey = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $idempotencyKey);
        $idempotentExists = PaymentTransaction::where('tenant_id', $tenantId)
            ->where(function ($q) use ($idempotencyKey, $escapedKey) {
                $q->where('reference_number', $idempotencyKey)
                    ->orWhereRaw("notes LIKE ? ESCAPE '!'", ["%[idempotency:{$escapedKey}]%"]);
            })
            ->exists();
        if ($idempotentExists) {
            throw new DomainException("Duplicate transaction: Idempotency key '{$idempotencyKey}' already processed.");
        }
    }
});
```
**Verdict:** **SECURE.** Re-entrant payment submissions with the same idempotency key or reference number are safely rejected.

---

## 4. Mobile Endpoint N+1 Query Audit & Mitigation

| Endpoint | Tested Controller | Current Query Behavior | N+1 Risk Assessment | Mobile Optimization Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **`/app/dcc/summary`** | `DoctorCommandCenterController` | Eager-loads `patient`, `appointment`, `clinicalNote`, `queueTickets`. | **LOW.** Bounded by `limit(15)` for visits and ledger rows. | Ensure patient options dropdown does not query all patients on initial mobile render. |
| **`/app/staff/dashboard`** | `StaffDashboardController` | Eager-loads `patient`, `dentist`, `scheduledDentist`, `queueTickets`. | **LOW.** Filtered by `today` and `branch_id`. | Dentists joined via active profiles. No N+1 observed. |
| **`/app/calendar/events`** | `AppointmentCalendarController` | Eager-loads `patient` and `dentist`. Dentists metadata cached in memory via Collection. | **LOW.** Filtered by start/end date range. | Maintain 7-day buffer for month view transitions. |
| **`/app/patients`** | `PatientDirectoryController` | Uses `PatientDirectoryService::paginate` with eager-loaded branch assignments and active doctor assignments. | **NONE.** Standard pagination (`per_page=15` or `25`). | Mobile list should use infinite scroll with page-based JSON fetching. |
| **`/app/follow-ups`** | `FollowUpCenterController` | Aggregates delivery status and invoice balances in bulk; builds `$patientsById` lookup array in memory. | **LOW.** Single debtor query capped at `limit(250)`. | Keep mobile tabs partitioned so debt follow-ups are loaded only when requested. |
| **`/app/billing`** | `BillingInvoiceController` | Eager-loads `items`, `payments.recordedBy`, `patient`, `doctor`, `branch`. | **LOW.** Bounded by `perPage` (default 100). | On mobile, default `per_page` to `25` to reduce initial JSON payload size. |

---

## 5. Decision & Exception Boundaries (`DEC-01..09`, `EX-01..13`)

The database layer honors all owner decisions and data migration exception boundaries:

- **`DEC-01` (Ledger Access vs Workspace):** `visit_treatment_ledgers` allow read access for authorized staff via patient profile or billing, while `patient_visits` and clinical encounter workspace remain strictly restricted to verified doctors.
- **`DEC-02` (Patient Registration):** `patients.email` and `patients.gender` are nullable, supporting quick mobile walk-in registration.
- **`DEC-03` (Doctor Release Logs):** `patient_release_logs` table records mandatory release reasons (`min:3`).
- **`DEC-04` (Zero-PHI Public Display):** `queue_tickets` exposed to `/display/{tenant}/{branch}` omit patient names and PHI (rendering only queue numbers).
- **`DEC-05` & `EX-01..13` (Historical Quarantine):** Historical legacy anomalies (615 orphan line items, 4 fully paid partial invoices, unassigned patients) remain isolated in legacy crosswalks and do not contaminate live operational tables.
- **`DEC-06` (Package Payment Remarks):** Remarks in `package_payments` remain optional.
- **`DEC-07` (Clinical Attachments):** `visit_attachments` access is restricted to verified clinicians.
- **`DEC-08` (Invoice Voiding):** `invoices.invoice_status = 'void'` mutations require administrative approval.
- **`DEC-09` (Verified Dentist Credentials):** Doctors require verified, active `dentist_profiles` and active `branch_memberships` without bypass to access clinical EMR tables.

---

## 6. Discovered Database Defects

### `QC-DB-01`: Patient Options Eager Loading in Home Summaries
- **Severity / Priority:** `P2`
- **Location:** [`app/Http/Controllers/Web/DoctorCommandCenterController.php:360`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/DoctorCommandCenterController.php#L360), [`app/Http/Controllers/Web/StaffDashboardController.php:198`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/StaffDashboardController.php#L198)
- **Problem:** DCC and Staff Dashboard summary payloads currently execute a query for up to 100 active patients to populate dropdown menus (`patientOptions`). On mobile devices with constrained memory and bandwidth, transmitting 100 patient records in the initial Home payload is inefficient.
- **Remediation:** Remove static patient options from the initial Home payload and rely exclusively on the async search endpoint (`/app/calendar/patients?q=...`), which already limits responses to 50 records.

### `QC-DB-02`: Billing Index Default Page Size on Mobile
- **Severity / Priority:** `P3`
- **Location:** [`app/Http/Controllers/Web/BillingInvoiceController.php:90`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/BillingInvoiceController.php#L90)
- **Problem:** `BillingInvoiceController::index()` defaults to `per_page = 100`. On mobile viewports, rendering 100 complex invoices with nested `items` and `payments` increases initial JSON payload size to over 250 KB.
- **Remediation:** Mobile requests should specify `per_page=20` or `per_page=25` via query parameter to ensure fast rendering.
