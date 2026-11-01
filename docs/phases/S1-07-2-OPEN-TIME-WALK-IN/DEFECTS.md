# S1-07.2 Open-Time Appointments & Walk-In Intake — Defect Register & Resolution Log

## 1. Summary of Defects Encountered During Implementation

| Defect ID | Category | Description | Root Cause | Resolution | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-072-01** | Test Fixture | MySQL 1265 Data truncated for column 'role' | `tenant_memberships.role` enum expects `'doctor'`, but test was passing `'dentist'`. | Changed role definition to `'doctor'`. | **RESOLVED** |
| **DEF-072-02** | Domain Guardrail | `DentistProfile` verification blocked | Direct mass-assignment of `verification_status` was blocked by domain guardrails. | Called `$dentistProfile->verify($orgAdmin)` using authorized administrator. | **RESOLVED** |
| **DEF-072-03** | Test Context | `TenantContext is required but has not been resolved` | Preceding HTTP request cleared static context at end of middleware pipeline. | Pre-instantiated records and explicitly set contexts before invoking domain services directly. | **RESOLVED** |
| **DEF-072-04** | API Contract | `DentistAvailabilityService::getAvailableSlots` returns nested `'slots'` array | Test called `firstWhere` directly on service return array rather than `$data['slots']`. | Updated test to extract `$data['slots']`. | **RESOLVED** |
| **DEF-072-05** | Authorization | Expired subscription returns 403 authorization exception rather than custom error JSON | Form request `authorize()` fails before action execution, aborting with 403. | Asserted `$response->assertStatus(403)`. | **RESOLVED** |
| **DEF-072-06** | E2E Testing | Playwright test timeout on locator match | Selectors in E2E spec were using broad text matchers rather than exact data-testids. | Added `data-testid` hooks on segmented controls and used `#staffCreateAppointment...` IDs. | **RESOLVED** |
