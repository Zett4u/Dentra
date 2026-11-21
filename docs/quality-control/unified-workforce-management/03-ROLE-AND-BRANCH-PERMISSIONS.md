# DENTRA V2 — Unified Workforce Management Architecture
## Document 03: Role and Branch Permissions & Governance

**Status:** Completed  
**Scope:** Authorization boundaries, multi-branch scoping, and operations mode governance  
**Author:** Senior SaaS Architect & Security Engineer  
**Date:** 2026-11-21  

---

### 1. Permission Matrix by Operational Role

| Workforce Action | Org Owner | Clinic Admin | Branch Manager | Licensed Doctor | Reception Staff |
|---|---|---|---|---|---|
| View Staff Directory | Full Access | Full Access | Branch Scoped | Read Only (Self/Peers) | Read Only |
| Invite Employees | Full Access | Full Access | Branch Scoped | Denied | Denied |
| Edit Employee Profile | Full Access | Full Access | Branch Scoped | Self Only | Self Only |
| Reset Employee Password | Full Access | Full Access | Branch Scoped | Self Only | Self Only |
| Suspend / Restore Employee | Full Access | Full Access | Denied | Denied | Denied |
| Assign Multi-Branch Access | Full Access | Full Access | Denied | Denied | Denied |
| Verify Doctor Credentials | Full Access | Full Access | Denied | Denied | Denied |
| Reject Doctor Credentials | Full Access | Full Access | Denied | Denied | Denied |
| View All Shift Schedules | Full Access | Full Access | Branch Scoped | Self Schedule | Self Schedule |
| Configure Doctor Shifts | Full Access | Full Access | Branch Scoped | Denied | Denied |
| Configure Reception Shifts | Full Access | Full Access | Branch Scoped | Denied | Denied |

---

### 2. Multi-Branch Isolation & Scoping Rules

1. **Tenant Isolation:** Every operation strictly scopes queries by `tenant_id` resolved from `TenantContext::current()`. Cross-tenant record retrieval or manipulation fails immediately with 404 / 403.
2. **Branch Manager Scoping:**
   - A `branch_admin` can only view, invite, or configure schedules for employees assigned to their branch.
   - Any attempt by a Branch Manager to modify an employee outside their authorized branch IDs is rejected with `403 UNAUTHORIZED_BRANCH_SCOPE`.
3. **Tenant-Wide Administrators (`org_owner`, `admin`):**
   - Can manage workforce across all branches of the tenant.
   - Can assign or remove employees from any branch.

---

### 3. Clinic Operations Mode Integration

1. **Team-Based Practice (Standard Staffed Clinic):**
   - Segregated operational roles.
   - Clinic Administrators and Practice Owners manage the workforce via Workforce Management.
   - Receptionists and Doctors operate within their respective front-desk and clinical workspaces.
   - Both Doctors and Receptionists have structured weekly schedules configured in Workforce Management.
2. **Solo Practice / All-in-One:**
   - Clinic Owners and verified Dentist-Admins have full administrative control plus operational override.
   - Allows managing relief staff, assistants, or part-time receptionists without switching user accounts.
   - Administrator override does not fabricate dummy credentials; actual doctors undergo standard verification.

---

### 4. Security Audit Trail

All workforce administrative actions trigger persistent audit logging in `security_audit_events`:
- `workforce.invited`: When an invitation is sent (`email`, `role`, `branch_ids`).
- `workforce.invitation_revoked`: When an invitation is cancelled.
- `member.updated`: When employee details, roles, or branch assignments change.
- `member.suspended` / `member.restored`: Account status transitions with reasons.
- `dentist_credentials.verified`: Doctor PRC verification approval.
- `dentist_credentials.rejected`: Rejection with audit-logged rationale.
- `dentist_schedule.updated`: Shift creation or schedule modifications.
