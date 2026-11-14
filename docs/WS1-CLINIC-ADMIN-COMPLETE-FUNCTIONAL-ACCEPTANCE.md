# WS1 — Complete Clinic Owner & Admin Functional Finalization

**Workstream:** WS1 — DENTRA V2  
**Target Staging:** `https://clinicstaging.xoftwarex.com`  
**Deployment Infrastructure:** Dokploy VPS (`187.124.139.188`), Container `dentra_staging_app`  
**Approved Role Model:** Enterprise Five-Role System (Super Admin, Clinic Admin / Owner, Doctor, Receptionist, Patient)  

---

## 1. Executive Summary & Defect Remediation

Following the resolution of the initial Central SSO onboarding and bootstrap flow for Clinic Owners, real operational testing revealed that the Clinic Administration workspace presented confusing, empty, or non-functional states:
1. **Unclear Workforce Directory:** The workforce management screen displayed only the clinic owner with no actionable guidance or inline workflows to add staff or doctors.
2. **Missing Doctor Onboarding & Verification:** The Doctors directory lacked an immediate invitation CTA, empty states gave no path forward, and rejection of invalid credentials lacked structured feedback.
3. **Fragmented Scheduling:** Schedules showed no doctors or hours and lacked a direct link to doctor verification.
4. **Free-Text Operating Hours:** Branch management used an arbitrary free-text string without structured weekly hours, lunch breaks, or day-by-day availability.
5. **Redundant Seat Quota Cards:** A repetitive 4-card plan banner occupied vertical real estate across every subpage.
6. **Hardcoded Branding:** The application sidebar displayed static initials (`'DDA'`) rather than the clinic's uploaded logo or dynamic practice initials.

To resolve these defects, DENTRA V2 has undergone an end-to-end functional completion across backend services, database models, frontend components, and security policies.

---

## 2. Core Functional Implementations

### 2.1 Dynamic Clinic Onboarding Wizard
- **Component:** `ClinicOnboardingWizard.tsx` (integrated directly into `Dashboard.tsx`).
- **Data Source:** `ClinicAdminWorkspaceService::getOnboardingProgress(int $tenantId)`.
- **7-Step Evaluation:**
  1. *Clinic Profile & Timezone:* Evaluated from tenant name and timezone configuration.
  2. *Branding & Visual Identity:* Checks `clinical_preferences['logo_url']`.
  3. *Practice Locations & Hours:* Validates active branches with structured operating schedules.
  4. *Team Onboarding:* Checks for invited or active staff and receptionists.
  5. *Doctor Verification:* Checks for doctors with verified or pending PRC credentials.
  6. *Weekly Schedules:* Checks for doctor availability records across active branches.
  7. *Readiness Review:* Evaluates complete clinical workflow operational readiness.
- **Dynamic UX:** Displays progress percentage, completed status badges, collapsible guidance, and direct "Complete Step" action buttons.

### 2.2 Clinic Branding & Visual Identity
- **Endpoint:** `POST /app/foundation/clinic-branding`.
- **Controller Action:** `FrontendFoundationController::storeClinicBranding(Request $request)`.
- **Storage & Security:**
  - File validation: Max 2MB, MIME types restricted to PNG, JPG, WebP, SVG.
  - Public disk storage: `tenant_branding/{tenantId}/{hash}.{ext}`.
  - Tenant association: Persisted to `tenants.clinical_preferences['logo_url']`.
  - Audit event: Logged as `clinic.branding.updated`.
  - Cache invalidation: Immediate tenant and workspace cache purge.
- **Dynamic Display:**
  - `Tenant::getLogoUrlAttribute()` exposes `logo_url`.
  - `HandleInertiaRequests` middleware injects `logo_url` into the shared tenant payload.
  - `AppShellLayout` dynamically renders the clinic's logo image in the sidebar and collapsed navigation, or falls back to practice initials (e.g., "Zen Dental" → "ZD").

### 2.3 Structured 7-Day Operating Hours
- **Component:** `StructuredHoursEditor.tsx` (integrated into `BranchFormModal.tsx`).
- **Data Schema:** Normalized 7-day structure (`monday` through `sunday`) containing:
  - `is_open` (boolean)
  - `open_time` (string `HH:mm`)
  - `close_time` (string `HH:mm`)
  - `break_start` (nullable string `HH:mm`)
  - `break_end` (nullable string `HH:mm`)
- **Presets:** 1-click presets for *Monday–Saturday (9:00 AM – 6:00 PM)*, *Monday–Friday (9:00 AM – 5:00 PM)*, and *All 7 Days*.
- **Summary Badges:** `Branch::getOperatingHoursSummary()` generates clean human-readable summaries (e.g., `Mon–Sat • 9:00 AM – 6:00 PM`).

### 2.4 Multi-Branch Operational Safety & Deactivation Guardrails
- **Branch Management Table:** Upgraded with real-time operational aggregates:
  - Workforce counts (doctors and staff assigned).
  - Today's activity (scheduled appointments and patients in waiting queue).
  - Structured operating hours pills.
- **Deactivation Guards:**
  - Cannot deactivate a branch if it has active, confirmed, or scheduled upcoming appointments.
  - Cannot deactivate a branch if it has active patients in the live queue.
  - Cannot deactivate a branch if it is the clinic's sole active practice location.

### 2.5 Doctor Credential Governance & Rejection Workflow
- **Invitation Integration:** Pending doctor invitations now appear directly in the `Doctors & Verification` table with an `'invited'` status badge.
- **Rejection Endpoint:** `POST /app/foundation/dentists/{id}/reject`.
- **Structured Audit:** Mandatory rejection reason recorded in `dentist_profiles.rejection_reason` and logged to `security_audit_events` (`dentist_credentials.rejected`).
- **Direct Scheduling Link:** Doctors with verified credentials have an immediate "Set Schedule" action button.

### 2.6 Seat Quota & Plan Governance Simplification
- The intrusive 4-card seat quota banner has been removed from all administrative subpages (`Staff`, `Doctors`, `Schedules`, `Branches`, `Settings`).
- Subpages now display an unobtrusive, compact plan badge in the breadcrumb bar (`Clinic-Pro • 1/15 Seats Used`).
- The full seat governance grid is reserved for the primary dashboard overview.

---

## 3. Five-Role Authorization & Security Boundaries

1. **Super Admin (Platform Operator):**
   - Restricted to `/app/platform/*`. Zero clinical PHI access. Cannot read medical charts, SOAP notes, or patient clinical histories.
2. **Clinic Admin / Clinic Owner:**
   - Full administration over clinic settings, branches, staff, doctors, schedules, billing, and operational metrics.
   - **Clinical Safety Boundary:** Administrative authority alone *never* permits signing SOAP notes, prescriptions, odontogram treatments, or clinical encounters. Signing requires a verified doctor profile (`DentistProfile`).
3. **Doctor:**
   - Verified clinical practitioner operating in the Doctor Command Center (DCC). Signs encounters, records diagnoses, and updates odontograms.
4. **Receptionist:**
   - Operational front-desk authority: Walk-in check-in, live queue orchestrator, appointment booking, follow-up management, and payment collection.
5. **Patient:**
   - Personal records, appointments, and billing receipts through the dedicated Patient Portal.
