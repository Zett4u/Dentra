# WS1 — Clinic Owner Multi-Branch Operational Workflow & Lifecycle Guide

**Workstream:** WS1 — DENTRA V2  
**Target Architecture:** Multi-Branch Practice Management with Central Enterprise Pairing  
**Audience:** Clinic Owners, Practice Managers, Clinical Directors  

---

## 1. Authentication & Tenant Resolution

1. **Central Single Sign-On:**
   - The Clinic Owner logs in at `https://staging.xoftwarex.com` using authorized credentials (e.g., `zendrick03gango@gmail.com`).
   - The owner launches **Clinic X / DENTRA**.
   - DENTRA's OIDC handler verifies the Central subject token, matches or bootstraps the tenant and user record, and establishes an authenticated session with role `org_owner`.
2. **Context Resolution:**
   - DENTRA automatically sets the active `tenant_id` and initial `current_branch_id` (e.g., Branch `#7: Dominguez`).
   - The owner is redirected to `/app/admin`.

---

## 2. Onboarding Wizard Execution

Upon entering `/app/admin`, the owner is presented with the **Clinic Setup & Onboarding Wizard**:
1. **Step 1: Clinic Profile & Regional Config:**
   - Navigates to `/app/admin/settings`.
   - Practice name, currency (PHP), and timezone (`Asia/Manila`) are confirmed.
2. **Step 2: Branding & Visual Identity:**
   - In Settings, the owner uploads the clinic's official PNG/JPG/SVG logo.
   - The logo is stored in secure public disk storage (`tenant_branding/{tenantId}/`).
   - The branding logo instantly appears across application headers and the left sidebar.
3. **Step 3: Branch Network & Operating Hours:**
   - Navigates to `/app/admin/branches`.
   - The owner reviews existing branches and configures standard weekly operating hours using the 7-day schedule editor.
   - Presets (e.g., *Mon–Sat 9AM–6PM*) or customized daily hours with lunch breaks (e.g., 12PM–1PM) are saved.
4. **Step 4: Staff & Receptionist Onboarding:**
   - Navigates to `/app/admin/staff`.
   - The owner clicks **"Invite Team Member"**, specifies email, first name, last name, and role (`staff` / `receptionist`), and sends the invitation.
5. **Step 5: Doctor Verification:**
   - Navigates to `/app/admin/doctors`.
   - The owner reviews registered practitioners, inspects PRC licenses and specializations, and verifies credentials (or rejects with a documented reason).
6. **Step 6: Workforce Schedules:**
   - Navigates to `/app/admin/schedules`.
   - The owner configures doctor shift rotations, assigning weekly consultation slots per branch.
7. **Step 7: Operational Readiness Review:**
   - The dashboard updates all metrics, displays 100% onboarding completion, and enables live reception, calendar appointments, and clinical charting.

---

## 3. Multi-Branch Operations

### 3.1 Branch Creation & Operating Hours
- To expand the practice, the owner clicks **"Add Practice Location"** at `/app/admin/branches`.
- The modal prompts for Branch Name, Address, Contact Phone, and Structured Operating Hours.
- The 7-day editor enables per-day toggles, opening times, closing times, and mandatory meal breaks.
- Stored hours are validated and converted into normalized arrays.

### 3.2 Cross-Branch Staff Allocation
- Staff members can be assigned to multiple branches simultaneously.
- In `/app/admin/staff`, the owner uses the Branch Assignment Matrix to toggle employee access across practice locations.
- Branch-isolated queries ensure staff only view patient records and appointments for their assigned locations.

### 3.3 Deactivation Safety Guardrails
- If a branch is scheduled for temporary closure or renovation, the owner can set `is_active: false`.
- **System Guardrails:**
  - *Active Appointments Check:* Rejects deactivation if upcoming appointments are booked for that location.
  - *Active Queue Check:* Rejects deactivation if patients are currently waiting or being attended in the clinic queue.
  - *Minimum Active Branch Requirement:* Rejects deactivation if it is the clinic's only remaining active branch.

---

## 4. Workforce Oversight & Credential Governance

1. **Role Governance:**
   - Clinic Owners can promote staff, change roles, or suspend accounts.
   - **Protection Rule:** The system strictly prevents revoking or suspending the last active `org_owner`.
2. **Clinical Credential Governance:**
   - Only verified doctors can be scheduled for patient encounters.
   - Pending doctor invitations are tracked alongside verified practitioners.
   - In the event of credential discrepancies (e.g., expired PRC license), the owner submits a formal rejection reason, updating the status to `rejected` and logging an immutable security audit event.
