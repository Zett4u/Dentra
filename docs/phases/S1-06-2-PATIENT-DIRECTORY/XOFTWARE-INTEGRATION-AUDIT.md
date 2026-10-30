# S1-06.2 — Xoftware X Integration & SSO Identity Audit

## 1. Audit Scope & Boundary Disclaimer

This document records the identity provider and multi-tenant authority boundaries governing S1-06.2.

> [!NOTE]
> **Explicit Disclaimer:** The reference repository `/home/zendrick/projects/Xoftware_X` is maintained strictly read-only. Live external OAuth/OIDC exchanges against production Xoftware identity servers remain unverified in local testing and are validated via local OAuth mock adapters.

---

## 2. SSO Identity & Patient Portal Boundary

1. **User Identity vs Patient Demographic Record:**
   - Patient records exist in `patients` table independently of user accounts.
   - A `User` account with role `patient` is linked via `patients.user_id` only when portal access is explicitly provisioned or linked.
   - For walk-in and front-desk reception registrations, `patients.user_id` is `NULL`.
2. **Patient Self-Access Verification:**
   - In `PatientDirectoryTest::test_patient_self_access_to_own_profile()`, verified that a patient user can view their own record (`user_id === actor->id`) while being strictly denied directory listing capabilities (`patients.list` returns 403).
3. **Cross-Tenant SSO Hijack Prevention:**
   - Xoftware OAuth callback and webhook handlers enforce tenant boundary isolation: an external token issued for Tenant B cannot be redeemed or linked to a patient in Tenant A.
