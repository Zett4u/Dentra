# WS1 — Workforce, Doctor Verification & Scheduling Acceptance

**Workstream:** WS1 — DENTRA V2  
**System Area:** Workforce Directory, Practitioner Credential Verification & Multi-Branch Scheduling  
**Target Staging:** `https://clinicstaging.xoftwarex.com`  
**Verified Baseline:** Commit `01923ff` (staging `d9aae6c9`)  

---

## 1. Workforce Directory & Lifecycle Governance

### 1.1 Member Discovery, Filtering & Pagination
- **Location:** `/app/admin/staff`
- **Capabilities:**
  - Real-time text search across member names, emails, and workforce codes (`WF-{id}`).
  - Multi-dimensional filters: Role (`all`, `org_owner`, `admin`, `doctor`, `staff`), Status (`all`, `active`, `suspended`), and Branch.
  - Reusable pagination footer (`data-testid="staff-pagination"`) with `Showing X to Y of Z members`, configurable rows-per-page selector, and page navigation controls (verified with multi-page datasets in `AdminDashboard.test.tsx` and live DOM check on staging).

### 1.2 Team Invitation Management
- **Action Modal:** `InviteTeamModal.tsx` (opened via `data-testid="btn-invite-team-member"`)
- **Supported Roles:** `Admin` (Clinic Administrator), `Doctor` (Clinical Dentist), `Staff` (Receptionist / Front Desk / Dental Assistant).
- **Branch Scope:** Selectable branch assignment upon invitation dispatch (`POST /app/foundation/invitations` -> `201 Created`).
- **Quota & Read-Only Governance:** Reads live synced quotas from Central (`used_users`, `pending_invitations`, `max_users`, `max_doctors`); hides invite actions and blocks `POST /app/foundation/invitations` (`403 SUBSCRIPTION_EXPIRED_READ_ONLY`) during suspended read-only state.
- **Invitation Actions:**
  - *Resend:* `POST /app/foundation/invitations/{id}/resend`.
  - *Revoke:* `POST /app/foundation/invitations/{id}/revoke` -> `200 OK`, frees reserved seat immediately.

---

## 2. Doctor Credential Verification & Governance

### 2.1 Practitioner Verification Matrix
- **Location:** `/app/admin/doctors`
- **Directory Inclusions:** Displays all active/registered clinicians alongside pending doctor invitations (`Invited` standing).
- **PRC Governance:**
  - Displays PRC license number (`PRC-...`), clinical specialization, chair assignment, prescribing/POS capabilities (`RX: AUTHORIZED`, `BILLING: ENABLED`), upcoming appointments/leave count, and reviewer metadata.
  - Status badges: `VERIFIED (ADMIN REVIEW)` (emerald), `PENDING REVIEW` (amber), `REJECTED` (rose, displaying latest rejection reason), `INVITED` (indigo).

### 2.2 Revocation, Rejection & Clinical Boundary Enforcement
- **Endpoints:**
  - `POST /app/foundation/dentists/{userId}/revoke`
  - `POST /app/foundation/dentists/{userId}/reject` (requires `reason` `min:5|max:500`)
  - `POST /app/foundation/dentists/{userId}/verify`
- **Security Audit Trail:** Every credential transition writes a `SecurityAuditEvent` (`dentist_credentials.revoked`, `dentist_credentials.rejected`, `dentist_credentials.verified`). On rejection, `ClinicAdminWorkspaceService` retrieves the latest `dentist_credentials.rejected` event's `context['reason']` for the `dentist_profile` and maps it to the UI `rejection_reason` field.
- **Clinical & Scheduling Enforcement:**
  - Live Playwright probe confirmed a rejected practitioner returns `422 DENTIST_NOT_VERIFIED` on `GET /app/calendar/slots`.
  - Verified practitioner accesses Doctor Command Center (`/app/dcc` -> `200 OK`), while non-doctor Clinic Owner/Admin receives `403` when attempting `/app/dcc`.

---

## 3. Multi-Branch Scheduling Architecture & Availability Synchronization

### 3.1 Weekly Availability Modal
- **Location:** `/app/admin/schedules` (`DentistScheduleModal.tsx`)
- **Configurable Fields:**
  - Per-doctor, per-branch shift assignment (`branch_id`).
  - Operating day checkboxes (`mon_working` through `sun_working`) + start/end times (`mon_start`/`mon_end`, etc.).
  - Break / lunch window (`lunch_start`, `lunch_end`, e.g., `12:00` – `13:00`).
  - Numeric slot duration input (`schedule-slot-duration`, e.g., `60` min), buffer minutes, max patients/day, and comma-separated `leave_dates` (`YYYY-MM-DD`, e.g., `2026-11-25`).

### 3.2 Front-Desk & Reception Availability Verification
- Directly verified on staging (`GET /app/calendar/slots` + `/app/reception` desktop view under Receptionist SSO):
  - **Working Weekday (`2026-11-16`, Monday):** Returned `200 OK`, `12` bookable 60-minute slots (`09:00:00` present; lunch window `12:00:00` excluded).
  - **Off-Duty Day (`2026-11-22`, Sunday unchecked):** Returned `200 OK`, `0` slots, `reason: "off_duty"`.
  - **Planned Leave Date (`2026-11-25`, configured in modal):** Returned `200 OK`, `0` slots, `reason: "on_leave"`.
  - **Receptionist Duty Card (`/app/reception`):** Immediately reflected verified practitioner availability (`Available`).
