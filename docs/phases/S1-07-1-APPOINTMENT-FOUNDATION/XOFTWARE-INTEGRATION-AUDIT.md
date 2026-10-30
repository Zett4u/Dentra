# S1-07.1 Appointment Foundation — Xoftware X Integration Audit

## 1. Identity & Tenant Boundary Review

- **Read-Only Reference Boundary**: `/home/zendrick/projects/Xoftware_X` and `ProjectClinic - Copy` remained strictly untouched throughout Phase S1-07.1.
- **SSO Identity Compatibility**: The `appointments` table uses `booked_by_user_id` and `dentist_user_id` referencing DENTRA V2's `users` table. This design is 100% compatible with Xoftware X SSO accounts linked via `external_identities`.
- **Tenant Isolation Compatibility**: All scheduling queries enforce `tenant_id` scoping via Eloquent's `BelongsToTenant` trait. In Stage 2 multi-tenant SaaS integration, appointments will seamlessly partition across independent Xoftware X clinic organizations.
- **Role Alignment**: Roles `org_owner`, `admin`, `doctor`, and `staff` retain established SaaS permission boundaries:
  - `org_owner` & `admin`: Full operational scheduling access across branches within the tenant.
  - `doctor`: Operational scheduling access for themselves and assigned branches.
  - `staff`: Operational scheduling access for their assigned branch.
  - `patient`: Staff scheduling routes are strictly blocked (403); patient-initiated portal booking will be delivered in Stage 3.
