# WS1 — Clinic Owner Multi-Branch Operational Workflow & Lifecycle Guide

**Workstream:** WS1 — DENTRA V2  
**Target Architecture:** Multi-Branch Practice Management with Central Enterprise Pairing (`https://clinicstaging.xoftwarex.com`)  
**Audience:** Clinic Owners, Practice Managers, Clinical Directors  

---

## 1. Authentication & Tenant Resolution

1. **Central Single Sign-On:**
   - The Clinic Owner authenticates through Xoftware X Central SSO (with TOTP 2FA when enabled).
   - Entering **DENTRA V2** resolves the verified Central subject token, matches or provisions the tenant and membership record without duplication, and establishes an active session with `org_owner` role (`staff_category: clinic_owner`).
2. **Context Resolution:**
   - DENTRA resolves the active `tenant_id` and `current_branch_id` from authorized branch memberships.
   - Switching branches via the top branch selector (`POST /app/context/branch`) updates active branch scope across dashboard metrics, schedules, reception queue, and calendar views without leaking records from unauthorized clinics.
   - The owner lands on `/app/admin`.

---

## 2. Onboarding Wizard Execution

Upon entering `/app/admin`, the owner sees the **Welcome to DENTRA — Set Up Your Clinic** onboarding wizard separating administrative configuration status from clinical readiness:
1. **Step 1: Clinic Profile & Regional Config (`/app/admin/preferences`):**
   - Practice display name, currency (e.g., `PHP`), timezone (e.g., `Asia/Manila`), clinic operations mode (`solo`, `team`, `hybrid`), default chart view, and transactional reply-to mailbox are configured and saved (`200 OK`).
2. **Step 2: Branding & Visual Identity (`/app/admin/preferences`):**
   - The owner selects a **PNG, JPG, or WebP** logo (max 2MB; `SVG` disallowed for XSS safety).
   - Client-side preview renders via CSP-compliant `FileReader.readAsDataURL` (`data:image/...`).
   - Upload persists to public disk storage (`tenant_branding/{tenantId}/`), updates `AppShellLayout` header/sidebar branding, and supports one-click logo removal (`DELETE /app/foundation/clinic-branding`).
3. **Step 3: Branch Network & Operating Hours (`/app/admin/branches`):**
   - The owner edits branch details and configures structured 7-day schedules (`StructuredHoursEditor`), lunch break intervals, and one-click weekday/weekend presets.
4. **Step 4: Staff & Receptionist Onboarding (`/app/admin/staff`):**
   - Displays paginated directory (`Showing X to Y of Z members`, configurable rows per page), search/role/status/branch filters, pending invitations tab, and cross-branch allocation matrix.
   - **"Invite Team Member"** opens `InviteTeamModal` to invite `admin`, `doctor`, or `staff` (e.g., `receptionist`), with resend/revoke controls (`POST /app/foundation/invitations`, `POST /app/foundation/invitations/{id}/revoke`).
5. **Step 5: Doctor Verification (`/app/admin/doctors`):**
   - Displays registered practitioners and pending doctor invites (`Invited` standing).
   - Owners/admins can inspect PRC license numbers, verify credentials, revoke standing, or formally reject credentials (`POST /app/foundation/dentists/{userId}/reject`) with a mandatory audit reason (`min:5`).
6. **Step 6: Workforce Schedules (`/app/admin/schedules`):**
   - Owners configure per-doctor, per-branch working days (Mon–Sun checkboxes), shift hours, lunch breaks (`12:00–13:00`), slot duration (e.g., `60` minutes), buffer minutes, daily capacity, and planned leave dates (`YYYY-MM-DD`).
7. **Step 7: Operational Readiness Review:**
   - Once verified doctors have active branch schedules, front-desk reception (`/app/reception`) and calendar slot availability (`/app/calendar/slots`) immediately reflect live hours, lunch exclusions, off-duty days, and leave dates.

---

## 3. Multi-Branch Operations

### 3.1 Branch Creation & Operating Hours
- Clicking **"Add Operational Branch"** on `/app/admin/branches` opens `BranchFormModal` for Branch Name, Address, Phone, Reply-To Email, Operations Mode, and 7-day `StructuredHoursEditor`.
- Normalized daily arrays (`is_open`, `open_time`, `close_time`, `break_start`, `break_end`) are persisted and summarized via `Branch::getOperatingHoursSummary()`.

### 3.2 Cross-Branch Staff Allocation & Active Branch Switching
- In `/app/admin/staff` (**Branch Matrix** tab), owners toggle per-member access across clinic branches.
- Switching between active branches updates reception, schedules, and calendar scope while keeping non-authorized branch data isolated.

### 3.3 Deactivation Safety Guardrails
- Clicking **Deactivate** (`PATCH /app/foundation/branches/{id}` with `status: 'inactive'`) enforces three guardrails in `FrontendFoundationController::updateBranch()`:
  - *Minimum Active Branch Guard:* Returns `422` (`UNSAFE_BRANCH_DEACTIVATION`) when attempting to deactivate the clinic's sole active branch.
  - *Active Appointments Guard:* Returns `422` if upcoming appointments (`pending_confirmation`, `confirmed`, `checked_in`, `seated`) exist on that branch.
  - *Active Queue Guard:* Returns `422` if active `QueueTicket` entries (`waiting`, `current`, `pending`) exist today on that branch.
  - When a secondary branch has no upcoming appointments or live queue tickets, deactivation succeeds cleanly (`200 OK`, `status = 'inactive'`).

---

## 4. Subscription State & Workforce Governance

1. **Last-Owner Protection:** The system blocks revoking or suspending the sole active `org_owner` (`test_sole_clinic_owner_cannot_be_suspended_by_self_or_admin`, `test_last_active_owner_cannot_be_revoked`).
2. **Real-Time Central Suspension & Resume:**
   - Central Xoftware X remains the sole subscription authority; subscription suspension propagates to DENTRA staging within ~1–2 seconds, immediately showing `Read-Only Subscription Mode` (`admin-readonly-banner`), hiding write actions (e.g., **Invite Team Member**), and blocking mutating requests with HTTP `403 SUBSCRIPTION_EXPIRED_READ_ONLY` while preserving reports/exports (`can_export: true`).
   - Central resumption restores `active` status and full write access without re-login.
