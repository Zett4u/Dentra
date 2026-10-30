# S1-06.3 Merge & Verification — Comprehensive Test Report

## 1. Quality Gate Summary

| Test Domain | Target Suite | Result | Assertions / Tests | Duration |
| :--- | :--- | :--- | :--- | :--- |
| **Backend Integration Tests** | `PatientEditingAndDuplicateTest.php` | **PASS** | 20 passed (71 assertions) | 7.74s |
| **Full Cumulative Backend Suite** | `php artisan test` | **PASS** | **269 passed (1,269 assertions)** | 30.34s |
| **Frontend Component Suite** | `FrontendFoundation.test.tsx` (Vitest) | **PASS** | **13 passed (13 tests)** | 1.62s |
| **Browser E2E Suite** | Playwright (Full Suite) | **PASS** | **5 passed (5 tests in 19.9s)** | 19.9s |
| **TypeScript Typecheck** | `tsc --noEmit` | **PASS** | 0 errors | 1.8s |
| **JavaScript / React Linter** | `eslint resources/js` | **PASS** | 0 warnings, 0 errors | 1.2s |
| **Code Formatting** | Laravel Pint | **PASS** | 100% compliant across modified files | 0.8s |
| **Security Auditing** | `npm audit` & `composer audit` | **PASS** | **0 vulnerabilities, 0 advisories** | 2.1s |

---

## 2. Integrated Feature Tests (`PatientEditingAndDuplicateTest.php`)

```text
   PASS  Tests\Feature\Patient\PatientEditingAndDuplicateTest
  ✓ unauthenticated requests to edit patient are rejected                6.29s  
  ✓ authorized receptionist can update demographic fields                0.11s  
  ✓ authorized clinic administrator can update patient                   0.07s  
  ✓ cross tenant patient edit fails with 404 preventing existence leak   0.05s  
  ✓ cross branch patient edit fails with 403 for branch restricted staff 0.05s  
  ✓ patient user cannot access staff edit endpoint                       0.05s  
  ✓ expired subscription blocks demographic edits                        0.05s  
  ✓ client supplied chart number and tenant id are strictly prohibited   0.06s  
  ✓ updating phone re encrypts and recomputes hmac enabling directory    0.09s  
  ✓ updating email re encrypts and recomputes hmac enabling directory    0.11s  
  ✓ unchanged phone and email do not re encrypt unnecessarily            0.10s  
  ✓ hard duplicate email collision in same tenant is rejected            0.07s  
  ✓ soft duplicate phone match triggers potential duplicate warning      0.06s  
  ✓ soft duplicate name and dob match triggers potential duplicate warn  0.08s  
  ✓ authorized duplicate override with valid reason and hash succeeds    0.12s  
  ✓ duplicate override cannot bypass hard email uniqueness               0.06s  
  ✓ optimistic concurrency conflict returns 409 when record is stale     0.06s  
  ✓ sequential concurrent edits with same initial timestamp trigger 409  0.10s  
  ✓ tampered candidate hash is rejected on duplicate override            0.06s  
  ✓ user model encrypts email and phone and hides ciphertexts and hmacs  0.05s  

  Tests:    20 passed (71 assertions)
  Duration: 7.74s
```

---

## 3. Browser End-to-End Test Suite

```text
Running 5 tests using 2 workers

  ✓  tests/e2e/foundation-poc.spec.ts (2.5s)
  ✓  tests/e2e/legacy-v1-exact-ui-mirror.spec.ts (11.4s)
  ✓  tests/e2e/patient-directory.spec.ts (4.8s)
  ✓  tests/e2e/patient-registration.spec.ts (2.9s)
  ✓  tests/e2e/patient-editing-duplicates.spec.ts (10.9s)

  5 passed (19.9s)
```
