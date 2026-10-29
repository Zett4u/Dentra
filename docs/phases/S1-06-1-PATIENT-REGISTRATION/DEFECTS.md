# S1-06.1 — Defects and Remediation Log

## 1. Defect Summary Table

| Defect ID | Severity | Component | Summary | Status | Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-061-01** | Low | Frontend (`RegistryShell.tsx`) | ESLint flagged explicit `any` casting on `SelectField` onChange events (`@typescript-eslint/no-explicit-any`). | **RESOLVED** | Replaced `any` with strict union types (`'male' \| 'female' \| 'other' \| 'prefer_not_to_say'` and `'walk_in' \| 'referral' \| 'online_booking' \| 'repeat' \| 'other'`). |
| **DEF-061-02** | Medium | Vitest Suite (`setup.ts` / Mock) | Vitest mock for `@inertiajs/react` omitted `usePage` and `useForm`, causing component tests to throw `No "usePage" export is defined`. | **RESOLVED** | Implemented realistic mocks for `usePage` and `useForm` in `resources/js/__tests__/FrontendFoundation.test.tsx` and supported fallback to direct props. |
| **DEF-061-03** | Medium | Frontend (`RegistryShell.tsx`) | ESLint flagged React Hook `usePage` called conditionally inside try-catch block (`react-hooks/rules-of-hooks`). | **RESOLVED** | Hoisted `usePage` call to the top level of the component function, ensuring unconditional hook invocation order. |
| **DEF-061-04** | Medium | PHPUnit Feature Tests | Post-HTTP assertion queries on `Patient::where()` failed with `TenantContext is required but has not been resolved`. | **RESOLVED** | Used `Patient::withoutGlobalScopes()` for direct out-of-band database assertions after middleware pipeline termination. |
| **DEF-061-05** | High | PHPUnit Feature Tests | `MockSubscriptionProvider::setTenantState()` method call failed as undefined in subscription test. | **RESOLVED** | Replaced with the canonical `MockSubscriptionProvider::setMockOverride($tenantId, new TenantEffectiveAccess(...))` API. |
| **DEF-061-06** | Medium | PHPUnit Feature Tests | Transaction rollback test failed because staff user had existing branch membership that bypassed invalid request `branch_id`. | **RESOLVED** | Refactored rollback test to mock `SecurityAuditService::logSecurityEvent()` throwing during transaction, validating complete rollback of both patient record and chart sequence. |
| **DEF-061-07** | High | Live Server Container (`dentra-s106-web`) | Container child process `php artisan serve` read local `.env` with `127.0.0.1`, causing 500 database connection refusal during Playwright run. | **RESOLVED** | Configured `.env` to route through container network host `dentra-s0-mysql`, successfully bringing up live server on port 8095 and achieving 100% Playwright test pass. |
