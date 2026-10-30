# S1-06.2 — Implementation Plan: Live Patient Search, Directory & Profile

## 1. Baseline State & Preconditions

- **Starting Branch:** `sprint0/audit-and-foundation` at merge commit `d298ebb` (merging S1-06.1 `4a61aec` with idempotency & unique-conflict controls).
- **Target Feature Branch:** `feature/s1-06-2-patient-directory`.
- **Pre-Implementation Checkpoint:** `scratch/pre-s1-06.2-20261030.bundle` (mode `0600`).
- **Baseline Test Suite:** 230 PHPUnit tests (1,084 assertions), 9 Vitest tests, 2 Playwright tests.
- **Reference Code (Read-Only):**
  - Legacy V1: `/home/zendrick/projects/ProjectClinic - Copy` (audited `ajax_get_patients.php` and `ajax_get_patient_record.php`).
  - Xoftware X: `/home/zendrick/projects/Xoftware_X`.

---

## 2. Architecture & Design Principles

```
Receptionist / Doctor / Staff
            │
            ▼
    GET /app/patients?search=...
            │
            ├─► Middleware: ['auth', 'tenant.context', 'branch.context']
            │
            ▼
 PatientDirectoryController::index()
            │
            ▼
 PatientDirectoryService::paginate()
            │
            ├─► Authorize: patients.list
            ├─► Scope: active tenant_id & assigned branch_id (or org admin bypass)
            ├─► Filter: Chart prefix | Phone HMAC | Email HMAC | Name prefix
            ├─► Order: last_name ASC, first_name ASC, id ASC (deterministic)
            ├─► Limit: max 50 / page (bounded)
            ├─► Transform: maskPhone (+63 917 *** **42), maskEmail (g***@domain)
            │
            ▼
 Render Inertia 'Patients/RegistryShell' with masked patients & filters
```

```
User clicks "Open Drawer" on Patient Row
            │
            ▼
    GET /app/patients/{id} (Accept: application/json)
            │
            ▼
 PatientDirectoryController::show()
            │
            ├─► Validate Tenant ID (404 BOLA protection)
            │
            ▼
 PatientProfileService::getProfile()
            │
            ├─► Authorize: patients.view / delegated_view
            ├─► Decrypt: phone, email, emergency_contact_phone via PatientCryptoService
            ├─► Load: primary branch & secondary branch assignments
            ├─► Audit: SecurityAuditService::logSecurityEvent('patient.viewed')
            │
            ▼
 Return JSON profile -> Populates Slide-Over Profile Drawer
```

---

## 3. Step-by-Step Implementation Sequence

1. **Patient Directory Domain Service (`PatientDirectoryService`):**
   - Implement `paginate(User $actor, TenantContext $tenantCtx, ?BranchContext $branchCtx, array $filters)`:
     - Capability gate: check `patients.list` via `CapabilityResolver`.
     - Tenant boundary: query `Patient::withoutGlobalScopes()->where('tenant_id', $tenantId)->whereNull('deleted_at')`.
     - Branch boundary: staff/doctor restricted to active branch assignment unless org admin bypass.
     - Search filter: apply indexed lookups across chart number prefix, phone HMAC, email HMAC, and name prefix.
     - Deterministic sort and bounded pagination.
     - Transform each item via `presentDirectoryItem()` applying phone and email masking.
2. **Patient Profile Domain Service (`PatientProfileService`):**
   - Implement `getProfile(Patient $patient, User $actor, TenantContext $tenantCtx, ?BranchContext $branchCtx)`:
     - Strict tenant check: `(int)$patient->tenant_id === (int)$tenantCtx->getTenantId()`.
     - Resource capability check: `patients.view` or `patient_portal.delegated_view`.
     - Decrypt contact envelopes via `PatientCryptoService`.
     - Emit scrubbed `patient.viewed` security audit event via `SecurityAuditService`.
     - Eager load primary and secondary branch assignments.
     - Return sanitized demographic payload with clinical alerts locked.
3. **Web Controller & Routes (`PatientDirectoryController` & `routes/web.php`):**
   - Create `PatientDirectoryController` with `index()` and `show()`.
   - Prevent implicit route model binding execution before tenant middleware by resolving `int|string $patient` inside controller with tenant verification.
   - Enforce `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache`.
   - Register routes:
     - `GET /app/patients` -> `PatientDirectoryController::index`
     - `GET /app/patients/{patient}` -> `PatientDirectoryController::show`
     - `GET /app/patients-shell` -> `FrontendFoundationController::patientRegistryShell` (retained for backward compatibility).
4. **Frontend Integration (`RegistryShell.tsx`):**
   - Accept server-supplied `patients` and `filters` props.
   - Connect `SearchInput` to debounced server query (`router.get('/app/patients', ...)`).
   - Render live records in `DataTable` with masked phone/email.
   - Add pagination toolbar for bounded page navigation.
   - Fetch decrypted profile on row click or "Open Drawer" from `GET /app/patients/${id}`.
   - Render decrypted phone, email, emergency contact, residential address, and branch assignments.
   - Add "Search this patient" button to registration success banner.
5. **Testing & Verification:**
   - Write comprehensive PHPUnit feature test suite `tests/Feature/Patient/PatientDirectoryTest.php` covering tenant isolation, branch isolation, search modes, contact masking, profile viewing, audit logging, and pagination.
   - Expand Vitest suite in `resources/js/__tests__/FrontendFoundation.test.tsx` for live directory rendering and profile drawer fetching.
   - Write and run Playwright E2E journey `tests/e2e/patient-directory.spec.ts` capturing real browser evidence screenshots.
   - Run complete regression battery: PHPUnit (249 tests), Vitest (11 tests), Playwright (3 tests), Pint, TypeScript, ESLint, npm audit, and composer audit.
