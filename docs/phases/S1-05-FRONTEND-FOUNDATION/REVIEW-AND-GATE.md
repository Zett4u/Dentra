# S1-05 — Architecture Review, Quality Gate & S1-06.1 Handoff Specification

## 1. Gate Verdict: **PASS (READY FOR S1-06.1 IMPLEMENTATION)**

- **Branch:** `feature/s1-05-frontend-foundation` (branched from `sprint0/audit-and-foundation` at `cbab5b2`)
- **ADR-002 Status:** Updated from `PROPOSED` to **`ADOPTED`** in [`docs/architecture/ADR-002-FRONTEND-ARCHITECTURE.md`](file:///home/zendrick/projects/Clinic/docs/architecture/ADR-002-FRONTEND-ARCHITECTURE.md).
- **Test & Security Baseline:**
  - PHPUnit: **`217` passing tests, `998` assertions, `0` failures** (up from `210` tests / `963` assertions).
  - Vitest: **`7` passing component tests, `0` failures**.
  - Playwright: **`1` passing end-to-end Chromium browser test** with captured visual evidence (`s1-05-foundation-poc.png`, `s1-05-patient-registry-shell.png`).
  - Composer & NPM Security Audits: **`0` Composer advisories, `0` npm vulnerabilities**.
  - Laravel Pint: **`0` style issues across all `5` modified PHP files** (`66` historical Sprint 0 style issues across `202` total files, reconciled in ADR-002 Section 5).

---

## 2. S1-06.1 Implementation Specification: Patient Registration End-to-End Vertical Slice

Ticket **S1-06.1** is the first production functional slice of the Legacy V1 clinic parity roadmap. It connects the S1-05 React UI primitives and S1-06 Patient Registry shell to the already-verified S1-01/S1-02/S1-03 Patient domain services.

### 2.1 Existing Backend Domain Services to Reuse (No Duplication)

| Service / Model | Path | Role in S1-06.1 |
| :--- | :--- | :--- |
| [`Patient`](file:///home/zendrick/projects/Clinic/app/Models/Patient.php) | `app/Models/Patient.php` | Tenant-scoped Eloquent model with automatic envelope encryption and blind index generation on save. |
| [`PatientCryptoService`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PatientCryptoService.php) | `app/Domains/Patient/Services/PatientCryptoService.php` | AES-256-GCM envelope encryption (`first_name`, `middle_name`, `last_name`, `mobile`, `email`, `address`, `allergies_summary`, `medical_alerts_summary`) and HMAC-SHA256 blind indexes (`last_name_bi`, `first_name_bi`, `mobile_bi`, `email_bi`). |
| [`ChartNumberService`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/ChartNumberService.php) | `app/Domains/Patient/Services/ChartNumberService.php` | Pessimistic-locked, gapless per-tenant/per-year chart number allocation (`generate($tenantId, $year)`). |
| [`PhoneNormalizationService`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PhoneNormalizationService.php) | `app/Domains/Patient/Services/PhoneNormalizationService.php` | Normalizes PH and international mobile numbers to canonical E.164 (`+639XXXXXXXXX`) before encryption and blind indexing. |
| [`PatientBranchAssignment`](file:///home/zendrick/projects/Clinic/app/Models/PatientBranchAssignment.php) | `app/Models/PatientBranchAssignment.php` | Assigns the newly registered patient to the active `BranchContext` (`assignment_type = 'primary'`). |
| [`PatientPolicy`](file:///home/zendrick/projects/Clinic/app/Policies/PatientPolicy.php) & [`CapabilityResolver`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Contracts/CapabilityResolver.php) | `app/Policies/PatientPolicy.php` | Enforces `patients.create` (`PatientPolicy::create`) and `patients.list` / `patients.view`. |

### 2.2 S1-05 Frontend Components to Reuse Directly in S1-06.1

- [`AppShellLayout.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx)
- [`PageHeader.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/PageHeader.tsx)
- [`Drawer.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/Drawer.tsx) (Registration slide-over form & Profile quick-view drawer)
- [`InputField.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/InputField.tsx) (`InputField` & `SelectField` bound to Inertia `useForm` validation errors)
- [`SearchInput.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/SearchInput.tsx)
- [`DataTable.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/DataTable.tsx)
- [`StateFeedback.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/StateFeedback.tsx) (`AlertBanner` for `POTENTIAL_DUPLICATE_PATIENT` 409 warning)

### 2.3 S1-06.1 Routes, Request Validation & Duplicate Detection Flow

1. **Routes (`routes/web.php` under `['auth', 'tenant.context', 'branch.context', 'operational.access']`):**
   - `GET /app/patients` (`PatientRegistryController::index`, name `patients.index`) — Requires `patients.list` capability; returns paginated, branch-scoped `PatientListResource` items with masked contact info.
   - `POST /app/patients` (`PatientRegistryController::store`, name `patients.store`) — Requires `patients.create` capability (`$this->authorize('create', Patient::class)`).
2. **Form Request (`StorePatientRequest`):**
   - Validates `first_name` (`required|string|max:120`), `middle_name` (`nullable|string|max:120`), `last_name` (`required|string|max:120`), `suffix` (`nullable|string|max:30`), `date_of_birth` (`required|date|before_or_equal:today`), `sex_at_birth` (`required|in:male,female,intersex,prefer_not_to_say`), `mobile_number` (`required|string|max:32`), `email` (`nullable|email|max:190`), `allergies_summary` (`nullable|string|max:1000`), `medical_alerts_summary` (`nullable|string|max:1000`), and `confirm_duplicate_override` (`nullable|boolean`).
3. **Deterministic Duplicate Check & Transactional Persistence:**
   - Compute `last_name_bi` and `mobile_bi` via `PatientCryptoService` + `PhoneNormalizationService`.
   - Query `Patient::where('tenant_id', $tenantId)->where(fn ($q) => $q->where(fn ($q2) => $q2->where('last_name_bi', $lastNameBi)->whereDate('date_of_birth', $dob))->orWhere('mobile_bi', $mobileBi))`.
   - If a match exists and `! $request->boolean('confirm_duplicate_override')`, return validation/conflict state (`POTENTIAL_DUPLICATE_PATIENT`) with masked summary of matched chart(s) so the `Drawer` displays the amber duplicate warning banner and confirmation checkbox.
   - Inside `DB::transaction()`: allocate immutable `chart_number` via `ChartNumberService::generate()`, persist `Patient`, create primary `PatientBranchAssignment` for `BranchContext::require()->getBranchId()`, and record an audit log entry.
