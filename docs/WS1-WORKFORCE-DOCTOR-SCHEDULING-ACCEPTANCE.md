# WS1 — Workforce, Doctor Verification & Scheduling Acceptance

**Workstream:** WS1 — DENTRA V2  
**System Area:** Workforce Directory, Practitioner Credential Verification & Multi-Branch Scheduling  
**Target Staging:** `https://clinicstaging.xoftwarex.com`  

---

## 1. Workforce Directory & Lifecycle Governance

### 1.1 Member Discovery & Filtering
- **Location:** `/app/admin/staff`
- **Capabilities:**
  - Real-time text search across member names, emails, and staff categories.
  - Multi-dimensional filters: Role (`all`, `admin`, `doctor`, `staff`), Status (`all`, `active`, `suspended`), and Branch.
  - Instant count indicators reflecting active filters.

### 1.2 Team Invitation Management
- **Action Modal:** `InviteTeamModal.tsx`
- **Supported Roles:** `Admin` (Clinic Administrator), `Doctor` (Clinical Dentist), `Staff` (Front Desk / Receptionist / Dental Assistant).
- **Branch Scope:** Selectable branch assignment upon invitation dispatch.
- **Invitation Actions:**
  - *Resend:* `POST /app/foundation/invitations/{id}/resend` re-dispatches the secure activation link.
  - *Revoke:* `POST /app/foundation/invitations/{id}/revoke` invalidates pending tokens.

---

## 2. Doctor Credential Verification & Governance

### 2.1 Practitioner Verification Matrix
- **Location:** `/app/admin/doctors`
- **Directory Inclusions:** Displays all registered practitioners alongside pending doctor invitations (`invited` status).
- **PRC Governance:**
  - Verifies Professional Regulation Commission (PRC) license number.
  - Displays clinical specialization (e.g., General Dentistry, Orthodontics, Endodontics).
  - Status badges: `Verified` (emerald), `Pending Review` (amber), `Rejected` (rose), `Invited` (indigo).

### 2.2 Rejection Workflow
- **Endpoint:** `POST /app/foundation/dentists/{userId}/reject`
- **Security Audit:** Rejection reason is mandatory (minimum 5 characters), recorded directly in `dentist_profiles.rejection_reason`, and permanently logged to `security_audit_events` with type `dentist_credentials.rejected`.
- **Clinical Enforcement:** Rejected doctors are prohibited from signing encounters or booking appointment slots.

---

## 3. Multi-Branch Scheduling Architecture

### 3.1 Weekly Availability
- **Location:** `/app/admin/schedules`
- **Schedule Configuration:**
  - Per-doctor, per-branch shift slots.
  - Operating day toggles (Monday through Sunday).
  - Shift start times, shift end times, and midday pause/break intervals.
- **Empty States:** When zero doctors are registered, the schedules page displays an actionable empty state guiding the administrator directly to the Doctor Verification onboarding screen.

### 3.2 Appointment Booking Integration
- Scheduled availability directly populates the front-desk appointment calendar (`/app/appointments`).
- Prevents double-booking or scheduling outside authorized doctor shift windows.
