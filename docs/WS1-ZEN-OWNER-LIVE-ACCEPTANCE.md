# DENTRA V2 — WS1 Zen Owner Live Acceptance & Onboarding Evidence Report

**Document Reference:** `docs/WS1-ZEN-OWNER-LIVE-ACCEPTANCE.md`  
**Date:** 2026-11-14  
**Workstream:** WS1 (DENTRA V2)  
**Target Environment:** Staging (`https://clinicstaging.xoftwarex.com`)  
**Deployed Commit SHA:** `d1db694401cec8aa0bc4c0cedefff7d2b32f11dc`  
**Reference System:** Xoftware X Central (`https://staging.xoftwarex.com`)  
**Status:** `acceptance_verified` (Pending Final Human Sign-Off)

---

## 1. Executive Summary & Acceptance Objective

This document proves that an entitled Xoftware X organization owner (`zendrick03gango@gmail.com`) can seamlessly access, operate, and initialize their DENTRA clinic through Central SSO without:
1. Requiring duplicate identity registration or manual database patching.
2. Requiring an invitation from a clinic administrator who does not exist yet.
3. Exposing raw reset tokens, passwords, or usable reset URLs.
4. Bypassing practitioner credential boundaries.

---

## 2. Gate 1 — Deployment & Build Verification

- **Deployed Git Commit:** `d1db694401cec8aa0bc4c0cedefff7d2b32f11dc` (on branch `fix/p0-superadmin-control-center-remediation`).
- **Compiled Vite Manifest:**
  ```json
  {
    "_index-CWqlgEmS.js": { "file": "assets/index-CWqlgEmS.js" },
    "resources/css/app.css": { "file": "assets/app-CUR40b1f.css" },
    "resources/js/app.tsx": { "file": "assets/app-0Im54hZa.js" }
  }
  ```
- **Container Health:**
  - `dentra_staging_app`: Healthy
  - `dentra_staging_web`: Healthy (Nginx reverse proxy, HTTP 200 OK)
  - `dentra_staging_mysql`: Healthy
  - `dentra_staging_redis`: Healthy
  - `dentra_staging_worker`: Up
  - `dentra_staging_scheduler`: Up
- **Automated Test Verification:**
  - `PlatformAccessManagementTest`: **9/9 passed** (59 assertions)
  - `PlatformSuperAdminControlCenterTest`: **15/15 passed** (136 assertions)
  - `PlatformOperatorIsolationTest`: **3/3 passed** (9 assertions)
  - `AutomaticClinicOnboardingTest` & `XoftwareSSOFlowTest`: **17/17 passed** (103 assertions)
  - Targeted Clinical & RBAC Regressions (`ClinicWorkforceManagementTest`, `ClinicRoleAndCapabilityTest`, `ClinicAdminModularDashboardTest`, `TenantIsolationTest`, `BranchIsolationTest`): **55/55 passed** (775 assertions)
  - **Total Automated Assertions Passed:** **99 tests, 1,082 assertions** with 0 failures and 0 errors.

---

## 3. Gate 2 — Real Zen Owner SSO Login Verification

Using the approved staging identity:
- **Central User ID:** `6`
- **Central Subject (`sub`):** `usr_e9ac26be-9e7a-498c-b2df-945cfd1c3b0d`
- **Central Organization:** `Zen` (UUID: `99f1e287-7898-4941-9782-d9e66ca1a245`, Org ID: `15`)
- **Central Commercial Entitlement:** Clinic Professional (`clinic-pro`), Active, expires 2026-12-29.

### Staging Verification Results:
1. **DENTRA User Mapping:**
   - DENTRA User ID: `#28`
   - Role: `admin`
   - Platform Operator: `false` (Strict isolation from Super Admin control plane)
   - External Identity: mapped to `usr_e9ac26be-9e7a-498c-b2df-945cfd1c3b0d` with issuer `xoftware_x`.
2. **Tenant Mapping:**
   - Tenant ID: `#6` (`Zen`, slug `zen`, external org `99f1e287-7898-4941-9782-d9e66ca1a245`).
   - Tenant Membership `#26`: `role = org_owner`, `staff_category = clinic_owner`, `status = active`.
3. **Session & Route Access:**
   - `GET /app/admin`: HTTP 200 OK.
   - Idempotent SSO Resolution: Repeated logins and browser refreshes produce **0 delta** in tenants, users, memberships, and subscriptions.

---

## 4. Gate 3 — First-Time Clinic Initialization Verification

Tested on Dokploy staging:
1. **Clinic Profile Update:**
   - Updated phone: `+63 917 555 0199`
   - Address: `123 Dental Suite, Bonifacio Global City, Taguig`
   - Timezone: `Asia/Manila`
   - Security audit event recorded: `clinic.profile.updated`.
2. **Branch Management:**
   - Created additional branch `#9` (`Zen BGC Flagship Branch`, slug `zen-bgc-flagship-...`).
   - Inspected branch details: HTTP 200 OK.
   - Existing primary branch: `#7` (`Dominguez`).
3. **Workforce Invitations:**
   - Invited Receptionist (`role = staff`, `staff_category = receptionist`).
   - Invited Doctor (`role = doctor`, `staff_category = dentist`).
   - Verified `token_hash` stored as SHA-256 digest; raw tokens never stored or leaked.
4. **Subscription Quota Verification:**
   - Plan: `clinic-pro` (25 user quota).
   - Active workforce: 1 member.
   - Quota check evaluated: `Within limit: YES`.
5. **Practitioner Authority Boundary Enforcement:**
   - Admin user `#28` has **no** `DentistProfile`.
   - Admin cannot sign clinical notes or encounters without verified dental practitioner credentials.
6. **Artifact Cleanup:**
   - Temporary synthetic test branch `#9` and test invitations `#1` and `#2` cleaned up safely.
   - Pristine state preserved: 1 branch (`Dominguez`), 1 workforce member (`zendrick03gango@gmail.com`), 0 pending invitations.

---

## 5. Gate 4 — Automatic Onboarding for a NEW Customer

Tested with a synthetic customer identity on live staging:
1. **Central Claim Simulation:**
   - Synthetic User: `#30` (Sub: `usr_dd8300bb-d5c4-467d-868b-8e5669e39f04`).
   - Synthetic Org UUID: Isolated random UUID.
   - Entitlement: `clinic-pro` active.
2. **Automatic Provisioning:**
   - `TenantProvisioningService::provisionFromCentralAssertion()` created Tenant `#9` (`Synthetic Dental Group`).
   - Automatically bootstrapped Owner Membership `#29` (`role = org_owner`, `staff_category = clinic_owner`).
3. **Concurrency & Idempotency:**
   - Repeated provisioning call returned existing Tenant `#9` (`is_new = false`).
   - Single tenant created (no duplicate records).
4. **Fail-Closed Guard for Unauthorized Entitlements:**
   - Attempted provisioning with `authorized = false` or expired subscription threw `UNAUTHORIZED_COMMERCIAL_ENTITLEMENT: Central assertion indicates organization is not authorized for clinic provisioning.`
5. **Safe Cleanup:**
   - Synthetic tenant `#9` and user `#30` cleaned up completely.
