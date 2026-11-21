# Quality Control: Staff Directory Implementation
**Module:** Unified Workforce Management (`/app/admin/workforce`)  
**Tab:** Staff Directory (`initialTab=directory`)  
**Workspace:** WS1 — DENTRA V2

---

## 1. Overview & Architectural Consolidation
Previously, Staff Management was fragmented across multiple independent endpoints:
- `/app/admin/staff`
- `/app/admin/team`
- `/app/admin/invitations`
- `/app/admin/staff-matrix`

Under the **Unified Workforce Management Architecture**, the Staff Directory serves as the primary consolidated personnel registry for all clinic human resources:
- Organization Owners & Administrators (`org_owner`, `admin`, `branch_admin`)
- Dentists & Associate Doctors (`doctor`)
- Clinical Assistants & Dental Hygienists (`staff` with `staff_category='assistant'`)
- Receptionists & Administrative Staff (`staff` with `staff_category='receptionist'`)

---

## 2. Component Implementation
- **Page Component:** `resources/js/Pages/Admin/Workforce.tsx`
- **Key State & Controls:**
  - `directorySearch`: Real-time text search by staff member name or email.
  - `directoryRoleFilter`: Filter by role (`all`, `doctor`, `receptionist`, `assistant`, `admin`, `owner`).
  - `directoryStatusFilter`: Filter by status (`all`, `active`, `suspended`).
  - `directoryBranchFilter`: Multi-branch filter scoping members by assigned branch ID.
  - `MemberDetailDrawer`: Side drawer for updating profile details, assigning operational roles, and managing branch assignments.
  - `InviteTeamModal`: Modal for inviting new workforce members with role selection and multi-branch allocation.
  - `RowActionMenu`: Accessible single 3-dot dropdown menu providing:
    - Edit Profile & Roles
    - Configure Shifts / Schedule
    - Doctor Credentials & Verification (if `role === 'doctor'`)
    - Suspend / Restore Account

---

## 3. Data Flow & Security
1. **Controller:** `ClinicAdminController::workforce` loads `$membersData` via `ClinicAdminWorkspaceService::getMembersData`.
2. **Eager Loading:** Eager-loads assigned `branch_memberships` and `dentist_schedules` for all clinic workforce members.
3. **Immutability & Safety:**
   - The last active Organization Owner cannot be suspended or demoted.
   - Self-suspension is strictly prohibited at both frontend and backend API layers.
   - Read-only mode gracefully disables mutation actions while maintaining visibility of personnel records.

---

## 4. Verification Evidence
- **Vitest Suite:** `resources/js/__tests__/UnifiedWorkforceManagement.test.tsx` (`renders the 5 unified workforce tabs and defaults to Staff Directory`).
- **Feature Test:** `tests/Feature/Admin/UnifiedWorkforceManagementTest.php` (`test_admin_can_access_unified_workforce_management_console`).
