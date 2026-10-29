# S1-05 — Defects & Remediations Log

## 1. Defects Identified and Remediated During S1-05 Implementation

| ID | Severity | Component | Description | Remediation & Verification |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-S105-01** | **Critical / Moderate (Dev Dependency)** | `vitest` (`<=4.1.11` transitive `@vitest/mocker` & `tinypool`) | Initial install of `vitest@^3.0.0` flagged 3 npm audit advisories (`GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`, `GHSA-5gmw-xhrv-c9v3`). | Upgraded dev dependency to `vitest@^5.0.5`. Re-ran `npm audit` $\rightarrow$ **`0` vulnerabilities**. |
| **DEF-S105-02** | **High** | `HandleInertiaRequests` Middleware Ordering | When `HandleInertiaRequests` executed in the global `web` middleware stack, eager evaluation of `share()` ran before route-level `ResolveTenantContext` (`tenant.context`) and `ResolveBranchContext` (`branch.context`), causing `TenantContext::current()` to be `null` during prop sharing. | Converted `HandleInertiaRequests::share()` properties (`auth`, `tenant`, `branch`, `capabilities`, `navigation`) to lazy closures evaluated at `Inertia::render()` time after all route middlewares have resolved. Verified by `FrontendFoundationTest`. |
| **DEF-S105-03** | **High** | `FrontendFoundationController::patientRegistryShell` | Checking only `patients.view` (without a resource) allowed a `patient` portal role to pass the directory check because `patients.view` is in `ROLE_PERMISSIONS` for `patient` (gated per-record when a `$resource` is passed). | Added authoritative check for `patients.list` (`['staff', 'doctor', 'admin', 'org_owner']`) in addition to `patients.view`. Verified by `FrontendFoundationTest::test_user_whose_role_lacks_patients_view_capability_is_denied_access_to_patient_registry_shell` (`403`). |
| **DEF-S105-04** | **Medium** | `vite.config.js` Manifest Compatibility | Building only `resources/js/app.tsx` removed `resources/js/app.js` from `public/build/manifest.json`, causing `welcome.blade.php` (`ExampleTest`) to throw `ViteException`. | Included both `'resources/js/app.js'` and `'resources/js/app.tsx'` in `vite.config.js` `input`. Verified by `ExampleTest` passing (`200 OK`). |

## 2. Open / Tracked Governance Items (Carried Forward Unchanged)

- **D-05:** Clinic approval required for reception radiograph access, billing voiding, and sensitive field visibility.
- **Dentist Credential Verification SOP:** Manual PRC license verification operational workflow.
- **G0-09:** Legacy V1 patient-data exposure review.
- **G0-07:** Missing original 12-month DOCX and academic reference.
- **G0-02:** Unsafe direct subscription webhook mutation (reserved for Stage 2).
- **Historical Backup Retention & Authorized Secret Rotation:** Preserved untouched; no keys rotated and no forensic archives deleted.
