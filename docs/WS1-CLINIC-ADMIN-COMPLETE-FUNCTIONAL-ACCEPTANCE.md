# WS1 — Complete Clinic Owner & Admin Functional Finalization

**Workstream:** WS1 — DENTRA V2  
**Target Staging:** `https://clinicstaging.xoftwarex.com`  
**Deployment Infrastructure:** Dokploy VPS (`187.124.139.188`), Container `dentra_staging_app`  
**Verified Baseline:** Local branch `feat/ws1-019-clinic-admin-finalization` (`01923ff`), Staging deployed SHA `d9aae6c9`, Vite assets `app-CjIOrXhN.js` / `app-DibQ3ErU.css`  
**Approved Role Model:** Enterprise Five-Role System (Super Admin, Clinic Admin / Owner, Doctor, Receptionist, Patient)  

---

## 1. Executive Summary & Defect Remediation

Following the resolution of the initial Central SSO onboarding and bootstrap flow for Clinic Owners, real operational testing revealed that the Clinic Administration workspace presented confusing, empty, or non-functional states:
1. **Unclear Workforce Directory:** The workforce management screen displayed only the clinic owner with no pagination or actionable guidance/inline workflows to add staff or doctors.
2. **Missing Doctor Onboarding & Verification:** The Doctors directory lacked an immediate invitation CTA, empty states gave no path forward, and rejection of invalid credentials lacked structured feedback.
3. **Fragmented Scheduling:** Schedules showed no doctors or hours and lacked a direct link to doctor verification.
4. **Free-Text Operating Hours:** Branch management used an arbitrary free-text string without structured weekly hours, lunch breaks, or day-by-day availability.
5. **Redundant Seat Quota Cards:** A repetitive 4-card plan banner occupied vertical real estate across every subpage.
6. **Hardcoded Branding & Staging Defects Remediated During Gate 12:**
   - The application sidebar now renders the uploaded practice logo or falls back cleanly to dynamic practice initials.
   - Added missing `use App\Models\QueueTicket;` import in `app/Http/Controllers/Web/FrontendFoundationController.php` (`updateBranch` Safety Guard 3 at line 1027) after live staging deactivation of a secondary branch hit `HTTP 500 Class "App\Http\Controllers\Web\QueueTicket" not found`.
   - Replaced `URL.createObjectURL(file)` with `FileReader.readAsDataURL(file)` in `resources/js/Pages/Admin/Preferences.tsx` so local logo previews comply with staging CSP `img-src 'self' data:` with zero console errors.

---

## 2. Core Functional Implementations

### 2.1 Dynamic Clinic Onboarding Wizard
- **Component:** `ClinicOnboardingWizard.tsx` (integrated into `Dashboard.tsx`).
- **Data Source:** `ClinicAdminWorkspaceService::getOnboardingProgress(int $tenantId)`.
- **7-Step Evaluation:**
  1. *Clinic Profile & Timezone:* Evaluated from tenant name and timezone configuration.
  2. *Branding & Visual Identity:* Checks `clinical_preferences['logo_url']`.
  3. *Practice Locations & Hours:* Validates active branches with structured operating schedules.
  4. *Team Onboarding:* Checks for invited or active staff and receptionists.
  5. *Doctor Verification:* Checks for doctors with verified or pending PRC credentials.
  6. *Weekly Schedules:* Checks for doctor availability records across active branches.
  7. *Readiness Review:* Evaluates complete clinical workflow operational readiness.
- **Dynamic UX:** Separates administrative setup progress from clinical readiness status (`5/7 Completed (71%)`), includes collapsible checklist guidance, and links each step directly to its target admin page.

### 2.2 Clinic Branding & Visual Identity
- **Upload Endpoint:** `POST /app/foundation/clinic-branding` (`FrontendFoundationController::storeClinicBranding`)
- **Removal Endpoint:** `DELETE /app/foundation/clinic-branding`
- **Storage & Security:**
  - File validation: Max 2MB; MIME/image types strictly restricted to **PNG, JPG, and WebP** (`SVG` and spoofed images are explicitly rejected with `422` to prevent stored XSS).
  - Client-side preview: Uses `FileReader.readAsDataURL(file)` (`data:image/...` URI), passing CSP `img-src 'self' data:`.
  - Public disk storage: `tenant_branding/{tenantId}/{hash}.{ext}`.
  - Tenant association: Persisted to `tenants.clinical_preferences['logo_url']`.
  - Audit event: Logged as `clinic.branding.updated` (and cleared cleanly on logo removal).
- **Dynamic Display:**
  - `Tenant::getLogoUrlAttribute()` exposes `logo_url`.
  - `HandleInertiaRequests` injects `logo_url` into shared tenant props.
  - `AppShellLayout` renders the uploaded clinic logo or dynamic practice initials (e.g., `DENTRA QA Clinic A` -> `DQC`).

### 2.3 Structured 7-Day Operating Hours
- **Component:** `StructuredHoursEditor.tsx` (integrated into `BranchFormModal.tsx`).
- **Data Schema:** Normalized 7-day structure (`monday` through `sunday`) containing:
  - `is_open` (boolean)
  - `open_time` (string `HH:mm`)
  - `close_time` (string `HH:mm`)
  - `break_start` (nullable string `HH:mm`)
  - `break_end` (nullable string `HH:mm`)
- **Presets:** 1-click presets for *Monday–Saturday (9:00 AM – 6:00 PM)*, *Monday–Friday (9:00 AM – 5:00 PM)*, and *All 7 Days*.
- **Summary Badges:** `Branch::getOperatingHoursSummary()` generates human-readable badges (e.g., `Mon–Sat • 9:00 AM – 6:00 PM`).

### 2.4 Multi-Branch Operational Safety & Deactivation Guardrails
- **Branch Management Table (`/app/admin/branches`):** Displays workforce counts (`docs` & `staff`), today's appointments and queue volume, structured operating hours pills, status badge, **Edit & Hours**, and **Deactivate** actions.
- **Deactivation Guards (`PATCH /app/foundation/branches/{id}` with `status: 'inactive'`):**
  - Blocks deactivation (`422`) if it is the clinic's sole active branch.
  - Blocks deactivation (`422`) if active or upcoming appointments (`pending_confirmation`, `confirmed`, `checked_in`, `seated`) exist for that branch.
  - Blocks deactivation (`422`) if active `QueueTicket` rows (`waiting`, `current`, `pending`) exist today for that branch.
  - Succeeds (`200 OK`) when deactivating a secondary empty branch while keeping another branch active.

### 2.5 Doctor Credential Governance & Rejection Workflow
- **Invitation Integration:** Pending doctor invitations appear directly in `/app/admin/doctors` with `Invited` standing alongside registered practitioners.
- **Rejection Endpoint:** `POST /app/foundation/dentists/{userId}/reject`.
- **Structured Audit:** Mandatory rejection reason (`min:5|max:500`) marks `DentistProfile` rejected via `$profile->reject($actor, $reason)`, invalidates user capability cache, and logs `SecurityAuditEvent` (`action = 'dentist_credentials.rejected'`, `resource_type = 'dentist_profile'`, `context['reason']`), which `ClinicAdminWorkspaceService` projects onto the `rejection_reason` DTO field rendered in the UI.
- **Availability & Clinical Gate:** Revoked/rejected doctors are blocked from signing encounters (`403`) and excluded from booking slots (`422 DENTIST_NOT_VERIFIED` from `GET /app/calendar/slots`).

### 2.6 Seat Quota & Plan Governance Simplification
- Removed redundant 4-card seat quota banners from administrative subpages (`Staff`, `Doctors`, `Schedules`, `Branches`, `Preferences`, `Roles`, `Reports`, `Audit Logs`).
- Subpages display a compact breadcrumb pill (`data-testid="admin-nav-plan-summary"`, e.g., `Plan: PRO • Seats: 4/25 • v7` / `v13` live from synced entitlement quotas).
- Dashboard overview renders the plan/subscription metadata badge (`CLINIC-PRO · Seats 4/25 · v7 · Exp Dec 7, 2026`) plus scoped operational metrics.

---

## 3. Verification Summary (Gate 13 & Gate 12)

- **Gate 13 Automated Checks (clean post-fix run):**
  - TypeScript: `tsc --noEmit` -> exit `0` (0 errors).
  - Vitest: `9` test files, `58/58` tests passed (`AdminDashboard.test.tsx` + 8 frontend suites).
  - Vite Production Build: `905` modules transformed -> `public/build/assets/app-CjIOrXhN.js`, `public/build/assets/app-DibQ3ErU.css`.
  - Sequential PHPUnit:
    - `ClinicOnboardingAndBrandingTest.php` + `ClinicAdminModularDashboardTest.php` -> **20 passed (526 assertions)**.
    - `RealtimeSubscriptionSyncTest.php` + `SatelliteEd25519WebhookTest.php` + `WebhookSecurityTest.php` -> **29 passed (109 assertions)**.
- **Gate 12 Live Browser Verification (`https://clinicstaging.xoftwarex.com`, Tenant `#3` `DENTRA QA Clinic A`):**
  - Journeys A–F + Desktop/Tablet/Mobile viewport checks passed with zero `5xx` responses, zero uncaught `pageerror` exceptions, and zero unexpected console errors. See [WS1-019-FINAL-OWNER-BROWSER-ACCEPTANCE.md](./WS1-019-FINAL-OWNER-BROWSER-ACCEPTANCE.md).

---

## 4. Five-Role Authorization & Security Boundaries

1. **Super Admin (Platform Operator):** Restricted to `/app/platform/*` with zero clinical PHI access.
2. **Clinic Admin / Clinic Owner:** Full clinic governance across settings, branches, staff pagination, doctor credentials, schedules, reports, and audit logs. Never permits clinical encounter signing without verified `DentistProfile` (`403` on `/app/dcc`).
3. **Doctor:** Verified clinical practitioner in Doctor Command Center (`/app/dcc`).
4. **Receptionist:** Front-desk intake, live queue orchestrator (`/app/reception`), calendar slot lookup (`/app/calendar/slots`), follow-ups, and billing.
5. **Patient:** Self-service Patient Portal access isolated by role and tenant boundaries.
