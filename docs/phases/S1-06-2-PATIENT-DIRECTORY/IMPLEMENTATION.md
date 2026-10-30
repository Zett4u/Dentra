# S1-06.2 — Implementation Report: Live Patient Search, Directory & Read-Only Profile

## 1. Executive Summary

- **Feature Milestone:** Live patient directory search, data minimization with contact masking, and read-only patient profile inspection in DENTRA V2.
- **Branch:** `feature/s1-06-2-patient-directory` (isolated from `sprint0/audit-and-foundation` @ `d298ebb`).
- **Core Outcome:** Receptionists, doctors, and clinic admins can search patients in their assigned branch using secure indexes (chart number prefix, phone HMAC, email HMAC, name prefix), view masked directory summaries, and click to inspect decrypted contact information and branch assignments within strict tenant boundaries.

---

## 2. Key Technical Implementations

### 2.1 Backend Services & Controller

1. **`app/Domains/Patient/Services/PatientDirectoryService.php`:**
   - **Authorization Gate:** Evaluates `patients.list` capability through `CapabilityResolver::can($actor, 'patients.list', $tenantCtx, $branchCtx)`.
   - **Tenant & Branch Query Scoping:**
     ```php
     $query = Patient::withoutGlobalScopes()
         ->where('tenant_id', $tenantId)
         ->whereNull('deleted_at');

     if ($branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
         $branchId = $branchCtx->getBranchId();
         $query->whereHas('branchAssignments', function ($q) use ($tenantId, $branchId) {
             $q->withoutGlobalScopes()
                 ->where('tenant_id', $tenantId)
                 ->where('branch_id', $branchId);
         });
     }
     ```
   - **Multi-Modal Indexed Search:**
     - Mode A: Chart Number prefix match on `uq_patients_tenant_chart` (`chart_number LIKE 'query%'`).
     - Mode B: Phone HMAC blind index exact match (`phone_lookup_hmac = computePhoneHmac(query)`).
     - Mode C: Email HMAC blind index exact match (`email_lookup_hmac = computeEmailHmac(query)`).
     - Mode D: Name prefix match on composite B-tree index `idx_patients_tenant_name` (`tenant_id, last_name, first_name`).
   - **Deterministic Sorting & Bounded Pagination:** Ordered by `last_name ASC, first_name ASC, id ASC`; pagination clamped to $[5, 50]$ items.
   - **Field-Level Privacy Masking:**
     - Mobile: `+63 917 *** **42` (Philippine standard E.164 masking).
     - Email: `g***@synthetic-demo.local`.
     - Raw ciphertexts and HMAC hashes are completely excluded from presentation payloads.

2. **`app/Domains/Patient/Services/PatientProfileService.php`:**
   - **Resource Authorization:** Checks `patients.view` on specific patient resource via `CapabilityResolver`, including patient self-access and guardian delegation.
   - **Cross-Tenant Boundary:** Fail-closed check: `(int)$patient->tenant_id === (int)$tenantCtx->getTenantId()`.
   - **Contact Decryption:** Uses `PatientCryptoService::decryptPhone`, `decryptEmail`, and `decryptEmergencyPhone`.
   - **Security Audit Trail:** Emits structured `patient.viewed` event via `SecurityAuditService::logSecurityEvent`:
     ```php
     $this->auditService->logSecurityEvent(
         actorType: 'user',
         actorId: (int) $actor->id,
         action: 'patient.viewed',
         tenantId: (int) $tenantCtx->getTenantId(),
         resourceType: 'patient',
         resourceId: (int) $patient->id,
         context: [
             'chart_number' => (string) $patient->chart_number,
             'branch_id' => $branchCtx?->getBranchId(),
             'actor_role' => $tenantCtx->getRole(),
         ]
     );
     ```
   - **Branch Association Eager Loading:** Eager loads `primaryBranchAssignment.branch` and all secondary branch assignments.
   - **Clinical Alert Lock:** Returns `allergies_summary: null` and `medical_alerts_summary: null` in compliance with front-desk clinical governance.

3. **`app/Http/Controllers/Web/PatientDirectoryController.php`:**
   - `index(Request $request)`: Validates inputs, invokes `PatientDirectoryService::paginate()`, and returns Inertia response `'Patients/RegistryShell'` or JSON response.
   - `show(Request $request, int|string $patient)`: Resolves patient via `Patient::withoutGlobalScopes()->where('id', $patient)->first()`, checks tenant identity (returning 404 on cross-tenant), and delegates to `PatientProfileService::getProfile()`.
   - Headers: Sets `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache`.

4. **`routes/web.php`:**
   - Registered `GET /app/patients` (`app.patients.index`).
   - Registered `GET /app/patients/{patient}` (`app.patients.show`).
   - Retained `GET /app/patients-shell` (`app.patients.shell`) for S1-06.1 regression suite compatibility.

---

### 2.2 Frontend Integration

1. **`resources/js/Pages/Patients/RegistryShell.tsx`:**
   - Dual-mode support: displays real live database records when `patients` prop is provided; falls back to synthetic dataset when in synthetic PoC mode.
   - Reactive search: debounced (350ms) search input issuing partial Inertia reloads (`router.get('/app/patients', { search })`).
   - Pagination controls: previous/next and numbered page buttons navigating through paginated server data.
   - Profile drawer: asynchronously fetches full patient profile from `GET /app/patients/${id}`, displaying decrypted mobile phone, email, residential address, emergency contact, primary branch, and branch memberships.
   - Registration integration: newly registered patient appears in the table immediately, with a quick-search button in the registration confirmation banner.

2. **`resources/js/types/inertia.ts`:**
   - Added interfaces `DirectoryPatientRecord`, `PaginatedResponse<T>`, `PaginationLink`, `PatientProfileBranch`, and `PatientProfileRecord`.

---

## 3. Files Created or Modified

| Path | Status | Purpose |
|---|---|---|
| `app/Domains/Patient/Services/PatientDirectoryService.php` | Created | Bounded, indexed search, branch scoping, contact masking |
| `app/Domains/Patient/Services/PatientProfileService.php` | Created | Profile authorization, contact decryption, audit logging |
| `app/Http/Controllers/Web/PatientDirectoryController.php` | Created | Directory index and read-only profile endpoints |
| `routes/web.php` | Modified | Added `/app/patients` and `/app/patients/{patient}` routes |
| `resources/js/Pages/Patients/RegistryShell.tsx` | Modified | Live table data, search debouncing, pagination, profile drawer |
| `resources/js/types/inertia.ts` | Modified | TypeScript types for directory and profile records |
| `tests/Feature/Patient/PatientDirectoryTest.php` | Created | 19 PHPUnit feature tests for directory and profile |
| `resources/js/__tests__/FrontendFoundation.test.tsx` | Modified | 2 new Vitest component tests for directory and profile drawer |
| `tests/e2e/patient-directory.spec.ts` | Created | Playwright E2E browser journey with screenshot evidence |
