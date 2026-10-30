# S1-06.2 — Defect Log, Root Cause Analysis & Resolutions

## Defect Summary

| ID | Component | Description | Root Cause | Resolution | Status |
|---|---|---|---|---|---|
| **DEF-01** | Routing / Model Binding | `TenantContext is required but has not been resolved` during `show(Request, Patient)` | Laravel's global `web` middleware group executes `SubstituteBindings` before route-specific `ResolveTenantContext` middleware. | Replaced implicit route model binding with `int|string $patient` and resolved patient record inside controller after tenant middleware. | **RESOLVED** |
| **DEF-02** | Test Fixture | `Duplicate entry for key uq_patients_tenant_email_hmac` | `createPatientFixture` in `PatientDirectoryTest` used a static default email and phone, causing collision when creating multiple patients in the same tenant. | Added dynamic random generation (`0917` + random 7 digits, unique email suffix) to `createPatientFixture`. | **RESOLVED** |
| **DEF-03** | Test Assertion | `Cache-Control header mismatch` in feature test | Controller sends `must-revalidate, no-cache, no-store, private`, while test asserted `no-cache, private`. | Updated test assertion to match `must-revalidate, no-cache, no-store, private`. | **RESOLVED** |
| **DEF-04** | Security Audit Test | `BadMethodCallException: Received LogManager::error()` | `Log::shouldReceive('info')` converted the entire facade to a mock, causing un-mocked error calls to fail. | Switched to `Log::spy()` and asserted `Log::shouldHaveReceived('info')`. | **RESOLVED** |
| **DEF-05** | Service / Masking | Masked phone formatted as `+639171 *** **67` instead of `+63 917 *** **67` | Substring offset in `maskPhone()` extracted 7 characters (`+639171`) instead of separate country and area codes. | Formatted Philippine mobile explicitly as `'+63 ' . substr($decrypted, 3, 3) . ' *** **' . substr($decrypted, -2)`. | **RESOLVED** |
| **DEF-06** | E2E Testing | `PageHeader` title mismatch breaking S1-05 / S1-06.1 Playwright tests | Header title was changed to `Patient Directory` instead of `Patient Registry`. | Standardized PageHeader title to `Patient Registry` across all iterations. | **RESOLVED** |
| **DEF-07** | Backward Compatibility | `FrontendFoundationTest` failed on `phase: 'S1-06.1'` | Mapping `/app/patients-shell` to `PatientDirectoryController::index` changed phase metadata from `S1-06.1` to `S1-06.2`. | Restored `/app/patients-shell` to `FrontendFoundationController::patientRegistryShell` and routed `/app/patients` to `PatientDirectoryController::index`. | **RESOLVED** |
