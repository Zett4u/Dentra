# DENTRA V2 — Unified Workforce Management Architecture
## Document 02: Unified Workforce Data Model & Architecture Design

**Status:** Completed  
**Scope:** Canonical entity relationships, schema preservation, and data flow for unified workforce management  
**Author:** Senior SaaS Architect & System Engineer  
**Date:** 2026-11-21  

---

### 1. Architectural Principles

1. **Zero Destructive Migrations:** Unifying workforce management does not require merging separate physical database tables or dropping existing schemas. The existing tables (`users`, `tenant_memberships`, `branch_memberships`, `dentist_profiles`, `dentist_schedules`, `workforce_invitations`) are conceptually modular and perfectly map to specialized concerns.
2. **Unified Subject Entity:** The subject of workforce management is the **Tenant Employee** represented by `TenantMembership` linked to `User`.
3. **Specialized Profiles:** Clinical doctor credentials (`DentistProfile`) exist as a 1-to-1 extension of a doctor employee. Non-clinical staff (receptionists, cashiers, assistants) do not have this extension.
4. **Generalized Shift Scheduling:** Shift schedules (`DentistSchedule`) are generalized to apply to **any employee** (`User` + `TenantMembership`) across any assigned branch. The schedule defines shift start/end and lunch breaks.

---

### 2. Entity Model Architecture

```
+-------------------------------------------------------------------------+
|                                  USER                                   |
|   id, first_name, last_name, email_ciphertext, phone_ciphertext, status |
+-------------------------------------------------------------------------+
                                    │
                                    ▼ (1 to N per clinic tenant)
+-------------------------------------------------------------------------+
|                            TENANT_MEMBERSHIP                            |
|   tenant_id, user_id, role, staff_category, operational_preset, status   |
+-------------------------------------------------------------------------+
         │                                       │
         ▼ (1 to N branches)                     ▼ (1 to N branches)
+------------------------------------+  +---------------------------------+
|         BRANCH_MEMBERSHIP          |  |         WORKFORCE_SCHEDULE      |
|   branch_id, role, preset, status  |  |  (physically: dentist_schedules)|
+------------------------------------+  |   branch_id, mon-sun start/end, |
                                        |   lunch_start, lunch_end        |
                                        +---------------------------------+
         │ (Conditional: Role = Doctor)
         ▼ (1 to 1)
+-------------------------------------------------------------------------+
|                            DENTIST_PROFILE                              |
|   license_number (PRC), specialization, verification_status,            |
|   can_prescribe, can_supervise, chair_assignment, leave_dates           |
+-------------------------------------------------------------------------+
```

---

### 3. Detailed Data Specifications

#### A. Staff Directory Entity
- **Source:** `TenantMembership` with eager-loaded `User` and `BranchMembership` records.
- **Roles:**
  - `org_owner`: Practice Owner / Executive.
  - `admin`: Practice Administrator.
  - `branch_admin`: Branch Operations Manager.
  - `doctor`: Clinical Dentist / Specialist.
  - `staff`: Front-desk, Receptionist, Dental Assistant, Cashier, Hygienist.
- **Staff Categories:** `dentist`, `receptionist`, `nurse`, `assistant`, `hygienist`, `biller`, `general_staff`.

#### B. Professional Credentials Entity (Doctor Specific)
- **Source:** `DentistProfile`.
- **Relationship:** Attached via `user_id` when `role === 'doctor'`.
- **Attributes:**
  - `license_number`: PRC Dental Board Registration number.
  - `specialization`: e.g., General Dentistry, Orthodontics, Endodontics, Oral Surgery, Pediatric Dentistry.
  - `verification_status`: `unverified` (pending admin check), `verified` (active clinical rights), `rejected` (requires resubmission), `revoked` (deactivated).
  - `chair_assignment`: Dedicated operatory chair identifier.
  - `can_prescribe`: Boolean indicating prescription authorization.

#### C. Workforce Schedule Entity (All Clinic Employees)
- **Source:** `DentistSchedule` (reused as the canonical workforce shift schedule).
- **Subject:** Any active employee `users.id` within `tenant_id` and `branch_id`.
- **Attributes:**
  - `mon_working` through `sun_working`: Working day flags.
  - `mon_start` / `mon_end` through `sun_start` / `sun_end`: Shift hours in `HH:MM:SS` format.
  - `lunch_start` / `lunch_end`: Scheduled break time.
  - `slot_duration_minutes`: Used for doctor appointment slot generation (defaults to 30 or 60 min; ignored for reception staff).
  - `appointment_buffer_minutes`: Buffer between appointments (clinical only).

---

### 4. Separation of Facility Hours vs. Employee Shifts

1. **Branch Operating Hours:**
   - Configured at `/app/admin/branches`.
   - Stored in `branches.operating_hours` (JSON).
   - Represents physical clinic open/closed times.
2. **Employee Shifts:**
   - Configured in Workforce Management.
   - Stored in `dentist_schedules`.
   - Represents when an individual staff member is on duty.
3. **Availability Intersection:**
   - For Doctors: Appointment booking slots are calculated via `DentistAvailabilityService` as the mathematical intersection of `branch_hours` and `doctor_schedule`.
   - For Receptionists: Shifts serve workforce coverage and shift planning. They do NOT register as bookable appointment slots.
