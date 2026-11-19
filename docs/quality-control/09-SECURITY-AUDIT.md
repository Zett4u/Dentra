# DENTRA V2 Quality Control: Security & Clinical Safety Audit (Stage 8 Baseline)

**Document ID:** `docs/quality-control/09-SECURITY-AUDIT.md`  
**Auditor:** `qc-be-db-sec-perf` (QC Permanent Swarm Agent 08 — Security, Clinical Privacy & Authorization Baseline Auditor)  
**Status:** `VERIFIED_COMPLETE`  
**Date:** November 19, 2026  
**Repository Working Copy:** `/home/zendrick/projects/Clinic`  
**Execution Context:** Strictly Read-Only Audit (Zero security bypasses, zero permission weakening)  

---

## 1. Executive Summary

This Security and Clinical Safety Audit establishes the threat model, mobile storage boundaries, and authorization invariants required for the **Stage 8 Mobile App Experience & Navigation Transformation** in DENTRA V2. The audit confirms that DENTRA V2 maintains an exceptionally secure baseline inherited from Stage 7 (OWASP ASVS 5.0.x alignment, strict CSP, secure HTTP headers, zero unsafe HTML rendering, after-commit queue dispatching, and cryptographic webhook verification).

### Crucial Findings for Stage 8 Mobile Implementation
1. **Server-Side Enforcement Invariant:** The mobile 5-tab bar (`Home`, `Calendar`, `Workspace`, `Patients`, `More`) and bottom sheets represent purely presentation-layer conveniences. **Backend authorization gates (`CapabilityResolver`, `TenantContext`, `BranchContext`, `ClinicalPlanGate`, `EnsurePlatformOperator`) remain the sole authoritative enforcement point.** Hiding or disabling a tab in React does not constitute security.
2. **PWA Storage & Privacy Verification:**
   - **Service Workers:** Zero service workers are registered in the application. Network responses are not cached in `CacheStorage`.
   - **Client Storage:** Zero PHI, tokens, medical histories, or financial payloads are stored in browser `localStorage` or `sessionStorage`. An exhaustive grep confirmed the only `sessionStorage` key in the entire codebase is `dentra_sidebar_scroll_top`.
   - **Cache Headers:** All authenticated Inertia and JSON responses emit `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache` via [`HandleInertiaRequests.php`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/HandleInertiaRequests.php).
3. **PWA Manifest Flaw Identified (`QC-SEC-01`):** In [`public/manifest.json`](file:///home/zendrick/projects/Clinic/public/manifest.json), `start_url` is hardcoded to `/app/calendar`. Installed mobile PWAs should launch to `/` so the backend gateway redirects each user to their role-authorized dashboard.

---

## 2. Stage 8 Mobile Threat Model

The transition to mobile interaction introduces specific threat vectors that must be defended strictly on the server:

```mermaid
flowchart TD
    subgraph MobileDevice["Client Device (PWA / Mobile Browser)"]
        UI["5-Tab Mobile Nav Bar\nHome | Calendar | Workspace | Patients | More"]
        Sheets["Touch Bottom Sheets\nQuick Actions | Drawer"]
        DoubleTap["Mobile Touch Rapid Tapping\nDouble-Submit / Network Jitter"]
    end
    
    subgraph NetworkEdge["Network & Middleware Layer"]
        CSP["Content Security Policy\n(nosniff, X-Frame-Options: DENY)"]
        NoStore["Cache-Control: no-store, private\nZero Disk/SW Caching of PHI"]
        Context["TenantContext + BranchContext\n(Session-Bound Tenant/Branch Validation)"]
    end
    
    subgraph CoreBackend["Authoritative Enforcement Gates"]
        PlanGate["ClinicalPlanGate\n(clinic-starter -> 403 on EMR/DCC)"]
        DentistGate["DEC-09 Verified Dentist Gate\n(Active Profile + Branch Membership)"]
        VoidGate["DEC-08 Admin Void Gate\n(403 for Staff and Doctors)"]
        PlatGate["EnsurePlatformOperator\n(Clinical roles strictly 403)"]
        WriteGate["EnforceOperationalAccess\n(Expired/Suspended -> Read-Only 403)"]
    end

    UI -->|Direct URI Manipulation| Context
    Sheets -->|API Request| Context
    DoubleTap -->|Concurrent POSTs| Context
    
    Context --> CSP
    CSP --> NoStore
    NoStore --> PlanGate
    PlanGate --> DentistGate
    DentistGate --> VoidGate
    VoidGate --> PlatGate
    PlatGate --> WriteGate
```

### Threat Vectors & Architectural Countermeasures

| Threat Identifier | Attack Vector / Scenario | Architectural Defense in DENTRA V2 |
| :--- | :--- | :--- |
| **`TM-MOB-01` (Direct URI Tampering)** | Non-doctor staff member navigates directly to `/app/clinical/encounters/123` on mobile. | [`ClinicalWorkspaceController::show`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalWorkspaceController.php#L37) executes `assertVerifiedClinicalDentist()`. Aborts immediately with `403` (`DEC-01`). |
| **`TM-MOB-02` (Cross-Tenant Snooping)** | Authenticated user modifies `tenant_id` or query parameters to inspect another clinic's records. | [`ResolveTenantContext`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/ResolveTenantContext.php) binds tenant identity strictly to the server-side authenticated session and database memberships. Requests for alien tenant IDs fail closed. |
| **`TM-MOB-03` (Cross-Branch Snooping)** | Doctor assigned to Branch A attempts to inspect records or queue tickets belonging to Branch B. | [`ResolveBranchContext`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/ResolveBranchContext.php) verifies active `BranchMembership`. Controllers abort with `403 BRANCH_ACCESS_DENIED` unless `isOrgAdminBypass()` is active. |
| **`TM-MOB-04` (Shared Device PHI Theft)** | Clinic staff member accesses mobile app on a shared clinic tablet; browser cache stores patient charts. | [`HandleInertiaRequests.php:214`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/HandleInertiaRequests.php#L214) forces `Cache-Control: no-store, no-cache, must-revalidate, private` on every authenticated response. Browser disk cache stores zero HTML/JSON. |
| **`TM-MOB-05` (Double-Tap Duplicate Charge)** | Cashier taps "Record Payment" twice rapidly on a mobile touchscreen with cellular lag. | [`RecordPaymentTransactionAction.php:88`](file:///home/zendrick/projects/Clinic/app/Domains/Billing/Actions/RecordPaymentTransactionAction.php#L88) enforces database transaction locking (`lockForUpdate`) and verifies idempotency keys. Repeated calls return `422 Duplicate transaction`. |
| **`TM-MOB-06` (Starter Plan Feature Bypass)** | Clinic on `clinic-starter` plan tries to access Doctor Command Center or Clinical Workspace. | [`ClinicalPlanGate::assertAllowed()`](file:///home/zendrick/projects/Clinic/app/Domains/Clinical/Support/ClinicalPlanGate.php#L14) detects `clinic-starter` and denies access with `403 PLAN_UPGRADE_REQUIRED`. Caught by [`bootstrap/app.php:75`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L75) to render `Errors/RestrictedAccess`. |
| **`TM-MOB-07` (Expired Plan Tampering)** | Clinic with expired subscription attempts to create walk-ins, edit notes, or collect payments. | [`EnforceOperationalAccess`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/EnforceOperationalAccess.php) intercepts all `POST`, `PUT`, `PATCH`, `DELETE` methods and returns `403 SUBSCRIPTION_EXPIRED_READ_ONLY`. Only data exports and renewals are allowed. |
| **`TM-MOB-08` (Platform Breach via Practice User)** | Practice doctor or clinic owner attempts to access Platform operations at `/app/platform`. | [`EnsurePlatformOperator:158`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/EnsurePlatformOperator.php#L158) verifies operator identity against Central via backchannel. Fails closed with `403 PLATFORM_OPERATOR_REQUIRED` and writes a security audit log event. |

---

## 3. Owner Decision Boundaries (`DEC-01` through `DEC-09`) Audit

Every owner decision established in historical audits was verified against active controller code:

- **`DEC-01` (Clinical Workspace Clinician Gate):**
  - **Rule:** Staff cannot access `/app/clinical/encounters/{visit}` (`403`).
  - **Code Verification:** Verified in `ClinicalWorkspaceController::show()`. Staff attempting access receives 403.
- **`DEC-02` (Patient Registration Data Integrity):**
  - **Rule:** `email` and `gender` are nullable in `StorePatientRequest` to support walk-ins.
  - **Code Verification:** Inspected `app/Http/Requests/StorePatientRequest.php:33-40`. Confirmed `nullable|email` and `nullable|in:male,female,other,prefer_not_to_say`.
- **`DEC-03` (Patient Doctor Release Audit Trail):**
  - **Rule:** Mandatory release reason (`min:3`) required for all roles.
  - **Code Verification:** Inspected `PatientDirectoryController::releaseDoctor()`. Confirmed `validate(['reason' => 'required|string|min:3'])` and logging into `patient_release_logs`.
- **`DEC-04` (Zero-PHI Waiting Room TV Display):**
  - **Rule:** Public waiting screen (`/display/{tenantSlug}/{branchSlug}`) exposes zero patient names or medical conditions.
  - **Code Verification:** Inspected `PublicQueueDisplayController.php`. Public state JSON emits only queue ticket numbers (e.g. `A-012`), dentist room, and status.
- **`DEC-05` (Historical Quarantine):**
  - **Rule:** 13 anomaly groups (`EX-01..EX-13`) isolated from active clinical queries.
  - **Code Verification:** Live database tables contain zero unparented orphan records.
- **`DEC-06` (Package Payment Remarks):**
  - **Rule:** Package payment remarks optional.
  - **Code Verification:** Verified in `PatientPackageController::recordPayment()`.
- **`DEC-07` (Clinical Attachments Clinician-Only):**
  - **Rule:** Medical photos and X-rays are strictly clinician-only (`403` for staff and non-practitioner admins).
  - **Code Verification:** Inspected `ClinicalAttachmentController::store()` and `show()`. Both enforce verified dentist checks and audit log viewing events.
- **`DEC-08` (Official Invoice Voiding):**
  - **Rule:** `BillingInvoiceController::voidInvoice` is strictly admin-only (`org_owner`, `admin`, `branch_admin`). Doctors and staff receive 403.
  - **Code Verification:** Confirmed at `BillingInvoiceController.php:562-564`.
- **`DEC-09` (Verified Dentist Credentials & Active Branch):**
  - **Rule:** Clinical capabilities (`/app/dcc`, `clinical_records.*`) require verified `DentistProfile` and active `BranchMembership` without bypass.
  - **Code Verification:** Confirmed in `CapabilityResolverService.php` and `DoctorCommandCenterController::assertDccAuthorized()`.

---

## 4. PWA & Mobile Client Storage Safety Verification

An exhaustive security review of the frontend assets in `resources/js/` was conducted to verify compliance with Philippine Republic Act 10173 (Data Privacy Act) and ISO/IEC 27701:

1. **Service Worker Audit:**
   - Command: `git grep -i "serviceWorker" resources/ public/`
   - Result: **0 occurrences.** No service worker is registered in the application.
   - Clinical Safety Finding: No automated browser cache storage (`CacheStorage`) stores authenticated responses or clinical charts.
2. **Local & Session Storage Audit:**
   - Command: `git grep -n -E "(localStorage|sessionStorage)" resources/js/`
   - Result: Only 2 lines in [`resources/js/Components/ui/AppShellLayout.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx#L147), which read and save the scroll position of the desktop navigation sidebar (`dentra_sidebar_scroll_top`).
   - Clinical Safety Finding: **ZERO** patient names, chart numbers, SOAP notes, diagnosis codes, prescription data, or auth tokens are written to client storage.
3. **Session Management:**
   - All authentication state is managed via secure, `HttpOnly`, `SameSite=Lax` session cookies. No JWTs or Bearer tokens are stored in JavaScript memory or local storage.

---

## 5. Discovered Security Defects

### `QC-SEC-01`: Hardcoded `start_url: "/app/calendar"` in PWA Web App Manifest
- **Severity / Priority:** `P2`
- **Location:** [`public/manifest.json:6`](file:///home/zendrick/projects/Clinic/public/manifest.json#L6)
- **Problem:** `public/manifest.json` defines `"start_url": "/app/calendar"`. When an operator, receptionist, or doctor installs DENTRA as a PWA on a mobile device and taps the home screen icon, the application always attempts to open `/app/calendar`. This breaks role-based navigation (e.g., Doctors expect DCC/Home, Receptionists expect Reception/Home, Platform operators get a 403 because they lack calendar access).
- **Remediation:** Update `public/manifest.json` to set `"start_url": "/"`. This routes requests through `FrontendFoundationController::root()`, which inspects the authenticated session and cleanly redirects to the role-appropriate destination.

### `QC-SEC-02`: Client-Side Double-Tap Prevention on Mobile Touch Forms
- **Severity / Priority:** `P1`
- **Location:** `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`, `resources/js/Pages/Staff/Dashboard.tsx`
- **Problem:** On mobile touchscreens, double-tapping submit buttons (e.g., booking an appointment or creating a walk-in queue ticket) before the first network response returns can dispatch concurrent HTTP requests.
- **Remediation:** In all mobile modal forms, enforce an `isSubmitting` state that immediately disables submit buttons and renders a loading spinner upon the first touch event.
