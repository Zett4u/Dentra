# DENTRA V2 — Unified Workforce Management Architecture
## Document 01: Current Architecture Audit

**Status:** Completed  
**Scope:** Staff Management, Doctors & Verification, Workforce Schedules consolidation into Unified Workforce Management  
**Author:** Senior SaaS Architect & System Engineer  
**Date:** 2026-11-21  

---

### 1. Executive Summary & Objective

The administrative console of DENTRA V2 currently splits workforce operations across three separate top-level sidebar navigation destinations and distinct views:
1. **Staff Management** (`/app/admin/staff`, `/app/admin/team`, `/app/admin/invitations`, `/app/admin/staff-matrix`)
2. **Doctors & Verification** (`/app/admin/doctors`)
3. **Workforce Schedules** (`/app/admin/schedules`)

This separation creates administrative friction, UI redundancy, and an artificial limitation: workforce weekly schedules currently only permit doctors to have shifts, leaving receptionists and clinical support staff without shift configurations.

All three modules govern the **same core entity**: people employed by the clinic tenant. The differences between them are their roles, operational capabilities, professional verification requirements, and shift availability.

This audit establishes the baseline facts across database models, controllers, services, authorization boundaries, and UI components before executing consolidation.

---

### 2. Existing Database Tables & Entity Relationships

```mermaid
erDiagram
    users ||--o{ tenant_memberships : "has membership in"
    users ||--o{ branch_memberships : "assigned to branch"
    users ||--o| dentist_profiles : "professional credentials (doctors)"
    users ||--o{ dentist_schedules : "weekly shift hours"
    tenants ||--o{ tenant_memberships : "employs"
    tenants ||--o{ branches : "operates"
    branches ||--o{ branch_memberships : "seats workforce"
    branches ||--o{ dentist_schedules : "hosts shift hours"
    tenants ||--o{ workforce_invitations : "pending invites"
```

#### A. `users` Table
- **Role:** Central authentication and individual identity (`first_name`, `last_name`, `email_ciphertext`, `phone_ciphertext`, `role`, `status`, `password`).
- **Isolation:** Users may hold memberships across multiple tenants or multiple branches. Identity is separated from tenant affiliation.

#### B. `tenant_memberships` Table
- **Role:** Canonical employment and role record for a tenant.
- **Columns:** `id`, `tenant_id`, `user_id`, `role` (`org_owner`, `admin`, `branch_admin`, `doctor`, `staff`), `staff_category` (`dentist`, `receptionist`, `nurse`, `assistant`, `biller`, etc.), `operational_preset`, `workforce_code`, `primary_branch_id`, `capability_overrides`, `status` (`active`, `suspended`, `inactive`), `suspension_reason`, `joined_at`, `revoked_at`.
- **Key Finding:** This table holds every employee, whether doctor, receptionist, assistant, or administrator.

#### C. `branch_memberships` Table
- **Role:** Multi-branch assignment and per-branch role overrides.
- **Columns:** `tenant_id`, `branch_id`, `user_id`, `role`, `operational_preset`, `capability_overrides`, `status`.
- **Key Finding:** A single employee can be active in multiple branches (e.g., Doctor in Makati, Receptionist in BGC).

#### D. `dentist_profiles` Table
- **Role:** Professional dental credentials and regulatory verification.
- **Columns:** `tenant_id`, `user_id`, `license_number` (PRC ID), `verification_status` (`unverified`, `verified`, `revoked`, `invited`, `rejected`), `specialization`, `primary_branch_id`, `chair_assignment`, `can_prescribe`, `can_supervise`, `can_collect_payments`, `leave_dates` (JSON array of dates), `verified_at`, `verified_by_user_id`, `expires_at`, `revoked_at`, `status`, `queue_status`.
- **Key Finding:** This table only exists for clinical dentists and doctors. Receptionists and administrative staff do not and must not have rows here.

#### E. `dentist_schedules` Table
- **Role:** Weekly working hours, shifts, breaks, and slot durations per branch.
- **Columns:** `id`, `tenant_id`, `dentist_user_id` (foreign key to `users.id`), `branch_id`, `mon_working`, `mon_start`, `mon_end`, `tue_working`, `tue_start`, `tue_end`, `wed_working`, `wed_start`, `wed_end`, `thu_working`, `thu_start`, `thu_end`, `fri_working`, `fri_start`, `fri_end`, `sat_working`, `sat_start`, `sat_end`, `sun_working`, `sun_start`, `sun_end`, `lunch_start`, `lunch_end`, `slot_duration_minutes`, `appointment_buffer_minutes`, `emergency_slots_enabled`, `max_patients_per_day`.
- **Key Finding:** Despite the historical table name `dentist_schedules`, the foreign key `dentist_user_id` simply targets `users.id`. The schedule structure (7-day open/close, shift start/end, lunch break) is 100% suitable for any clinic employee (receptionists, assistants, cashiers, doctors).

#### F. `workforce_invitations` Table
- **Role:** Pre-registration invitations queue (`email`, `role`, `staff_category`, `branch_ids`, `invitation_token`, `status`, `expires_at`).

---

### 3. Backend Endpoints & Controller Audit

| Current Route | Controller Action | Purpose | Target Entity |
|---|---|---|---|
| `GET /app/admin/staff` | `ClinicAdminController@staff` | Renders staff directory, invites & matrix | `TenantMembership`, `User` |
| `GET /app/admin/team` | `ClinicAdminController@team` | Legacy alias for staff directory | `TenantMembership`, `User` |
| `GET /app/admin/invitations` | `ClinicAdminController@invitations` | Legacy alias for pending invites | `WorkforceInvitation` |
| `GET /app/admin/doctors` | `ClinicAdminController@doctors` | Renders doctor credentials & verification | `DentistProfile`, `User` |
| `GET /app/admin/schedules` | `ClinicAdminController@schedules` | Renders weekly schedule table | `DentistSchedule` |
| `GET /app/admin/staff-matrix` | `ClinicAdminController@staffMatrix` | Branch assignment matrix | `BranchMembership` |
| `POST /app/foundation/invitations` | `FrontendFoundationController@storeInvitation` | Sends invite email & creates token | `WorkforceInvitation` |
| `POST /app/foundation/members/{userId}` | `FrontendFoundationController@updateMember` | Edits staff details & roles | `User`, `TenantMembership` |
| `POST /app/foundation/members/{userId}/reset-password` | `FrontendFoundationController@resetMemberPassword` | Password reset link/temporary | `User` |
| `POST /app/foundation/dentists/{userId}/credentials` | `FrontendFoundationController@updateDentistCredentials` | Updates PRC license & permissions | `DentistProfile` |
| `POST /app/foundation/dentists/{userId}/verify` | `FrontendFoundationController@verifyDentist` | Approves PRC verification | `DentistProfile` |
| `POST /app/foundation/dentists/{userId}/reject` | `FrontendFoundationController@rejectDentistCredentials` | Rejects PRC verification with reason | `DentistProfile` |
| `POST /app/foundation/dentists/{userId}/revoke` | `FrontendFoundationController@revokeDentist` | Revokes verified standing | `DentistProfile` |
| `POST /app/foundation/dentists/{userId}/schedule` | `FrontendFoundationController@updateDentistSchedule` | Saves weekly shift hours | `DentistSchedule` |
| `POST /app/foundation/staff/assign-branch` | `FrontendFoundationController@assignStaffBranch` | Toggles branch access | `BranchMembership` |

#### Key Artificial Restriction Found in Backend:
In `FrontendFoundationController::updateDentistSchedule` (lines 2654-2656):
```php
if (! $targetMembership || $targetMembership->role !== 'doctor') {
    abort(403, 'CROSS_TENANT_OR_NON_DOCTOR_DENIED: Target user must hold an active doctor membership in this clinic.');
}
```
This check artificially blocked scheduling for receptionists, assistants, and non-doctor employees even though the underlying table and schedule columns cleanly support any user ID.

---

### 4. Frontend Component Audit & Redundancies

1. **Sidebar Navigation Redundancy:**
   - `AppShellLayout.tsx` renders three separate items under `ADMINISTRATION`:
     - Staff Management (`/app/admin/staff`)
     - Doctors & Verification (`/app/admin/doctors`)
     - Workforce Schedules (`/app/admin/schedules`)
2. **Page Duplication:**
   - Both `Staff.tsx` and `Doctors.tsx` contain their own `InviteTeamModal` triggers.
   - Both `Staff.tsx` and `Doctors.tsx` display doctor professional details, but in different formats.
   - `Schedules.tsx` only lists doctors and ignores other workforce members.
3. **Modal Reusability:**
   - `DentistScheduleModal.tsx`: Configures weekly working hours. It only needs minor label generalization (e.g., "Workforce Schedule Modal") to configure shifts for both Receptionists and Doctors. For non-doctors, clinical slot durations (`slot_duration_minutes`, `max_patients_per_day`) can be hidden or set to default without affecting non-clinical workflows.
   - `DentistCredentialsModal.tsx`: Doctor-only credentials modal (PRC license, specialization, chair assignment). Used when an employee has the Doctor role.
   - `MemberDetailDrawer.tsx`: Full staff drawer (profile, roles, branches, password reset, capabilities).

---

### 5. Role and Capability Analysis

1. **Staff Roles:**
   - `org_owner`: Practice owner, administrative standing, can oversee all workforce.
   - `admin`: Clinic administrator, manages workforce, credentials, schedules.
   - `branch_admin`: Branch manager, manages workforce assigned to their branch.
   - `doctor`: Licensed dentist, clinical operations (DCC), requires professional verification.
   - `staff`: Front-desk, receptionist, dental assistant, hygienist, cashier.
2. **Capabilities:**
   - `users.manage`: Add, edit, invite, suspend, reset passwords.
   - `branches.manage`: Assign workforce to branches.
   - `dentists.verify`: Review and verify doctor credentials and PRC licenses.
   - `schedules.manage`: Configure shift hours and weekly schedules.

---

### 6. Recommended Canonical Architecture

```
/app/admin/workforce (Primary Route)
  ├── Tab 1: Staff Directory (All Employees: Doctors, Receptionists, Admins)
  ├── Tab 2: Professional Profiles & Verification (Doctor Credentials, PRC verification)
  └── Tab 3: Workforce Schedules (All Staff Schedules: Doctors, Receptionists, Assistants)
```

1. **Unified Sidebar Entry:**
   - Label: `Workforce Management`
   - Route: `/app/admin/workforce` (with legacy routes `/app/admin/staff`, `/app/admin/doctors`, `/app/admin/schedules` redirecting or rendering the unified page with the appropriate active tab).
2. **Data Model Safety:**
   - **No table drops or destructive migrations.**
   - Retain `tenant_memberships`, `branch_memberships`, `dentist_profiles`, and `dentist_schedules`.
   - Generalize schedule loading so that `getMembersData` or `getSchedulesData` returns schedules for all clinic employees.
   - Lift the non-doctor restriction in `updateDentistSchedule` so receptionists and other staff can be scheduled.
3. **Appointment Safety:**
   - `DentistAvailabilityService` continues to evaluate appointments strictly for Doctor IDs. Receptionist shifts in the schedule table do NOT generate appointment slots, ensuring zero clinical regression.
