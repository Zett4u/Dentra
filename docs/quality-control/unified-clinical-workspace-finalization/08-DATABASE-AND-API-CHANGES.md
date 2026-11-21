# 08 — DATABASE AND API SPECIFICATION CHANGES
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Repository Encapsulation, Endpoint Contracts, and Decoupled Actions  
**Date:** November 21, 2026  

---

## 1. Canonical Repository Creation
**Class:** `App\Domains\Workspace\Repositories\DigitalIndexCardRepository`  
**File:** `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php`

**Responsibilities:**
- `getPatientLedgerRows(int $patientId, int $tenantId): Collection`
- `getVisitLedgerRows(int $visitId, int $tenantId): Collection`
- `calculateLifetimeTotals(int $patientId, int $tenantId): array`
- `calculateVisitTotals(int $visitId, int $tenantId): array`
- `saveLedgerRows(int $visitId, int $tenantId, array $rows, User $actor, string $reason): array`
- `recordPaymentAllocation(int $rowId, int $tenantId, float $amount, string $method, ?string $remarks, User $actor): VisitTreatmentLedger`
- `cancelLedgerRow(int $rowId, int $tenantId, string $reason, User $actor): bool`

---

## 2. API Endpoints

### A. Resolve Patient Clinical Workspace
- **Route:** `GET /app/clinical/patients/{patient}/workspace`
- **Controller:** `App\Http\Controllers\Web\ClinicalWorkspaceController::resolvePatientWorkspace`
- **Behavior:**
  1. Checks for an active `in_progress` encounter for the patient. If found, redirects to `/app/clinical/encounters/{openVisit->id}`.
  2. If none active, checks for the latest completed encounter. If found, redirects to `/app/clinical/encounters/{latestVisit->id}`.
  3. If zero visits exist, creates an initial clinical encounter and redirects to `/app/clinical/encounters/{newVisit->id}`.
- **Guarantee:** Patient Records and DCC always open the exact same Clinical Workspace component.

### B. Shared Inertia Props
- **File:** `app/Http/Middleware/HandleInertiaRequests.php`
- **Addition:**
  ```php
  'default_clinical_chart' => $tenantModel?->default_clinical_chart ?? 'split',
  ```
  Added to the shared `tenant` dictionary so both DCC and Patient Records automatically receive the clinic default.

### C. Clinical Odontogram Condition Decoupling
- **Action:** `App\Domains\Clinical\Actions\GetPatientOdontogramAction`
- **Change:** Removed legacy keyword inference that mutated tooth condition based on text inside treatment ledger finding strings.
- **Action:** `App\Domains\Clinical\Actions\SaveToothConditionAction`
- **Change:** Idempotent recording of clinical finding in `visit_treatment_ledgers` (with `fee = 0.00`, `paid = 0.00`) when charting tooth conditions in Odontogram-only or Split view.
