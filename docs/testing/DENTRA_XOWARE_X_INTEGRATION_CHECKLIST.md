# DENTRA <-> Xoftware X Integration & Subscription Safety Checklist

**Document ID:** `docs/testing/DENTRA_XOWARE_X_INTEGRATION_CHECKLIST.md`  
**Phases Covered:** Phase Eight (Subscription & Payment Safety Audit) & Phase Nine (Xoftware X Integration Contract)  
**Date:** 2026-11-24  
**Workstream:** WS1 — DENTRA V2 (`/home/zendrick/projects/Clinic`)

---

## 1. Phase Eight Forensic Report: Why the System Displayed an Active Paid (`Pro Plan`) Subscription Without Payment

### 1.1 Authoritative Database & Code Trace

In strict adherence to Phase Eight (`Do not create payment records, do not alter payment history, do not silently upgrade or downgrade accounts`), we traced the live MySQL database (`clinic_v2_testing` on `dentra-s0-mysql`) and the authentication/entitlement pipeline from end to end.

Here is the exact evidence from the live database:

1. **`tenants` table (`id = 1`)**:
   - `name`: `"Dentra Manila Dental Center"`
   - `slug`: `"dentra-dev-clinic"`
   - `status`: `"active"`
   - `operations_mode`: `"solo_practice"`
   - `xoftware_org_id`: **`NULL`** (Not linked to a real Xoftware X Central organization UUID!)
   - `created_at`: `"2026-11-22 03:09:18"`
2. **`tenant_subscriptions` table (`id = 1`)**:
   - `tenant_id`: `1`
   - `plan_code`: **`"dentra_pro"`**
   - `status`: **`"active"`**
   - `effective_from`: `"2026-11-12 04:51:44"`
   - `expires_at`: `"2026-12-17 04:51:44"`
   - `entitlements`: `{"max_users": 25, "max_doctors": 10, "max_branches": 5}`
   - `external_subscription_id`: **`NULL`**
   - `last_synced_at`: **`NULL`**
3. **`external_identities` table**: **`0` rows** (empty).
4. **`satellite_pairing_trusts` table**: **`0` rows** (unpaired local environment).

### 1.2 Root Causes Explaining Why "Pro Plan Active" Was Displayed Without Payment

There are **three specific mechanisms** in the codebase that caused the system to display **`Pro Plan Active`** without a completed payment:

#### Cause 1 (Primary Cause in Current Local DB): `FrontendFoundationController::establishDevSession` (`/dev/session-login`) Hardcodes `plan_code = 'dentra_pro'` and `status = ACTIVE`
- **File:** [app/Http/Controllers/Web/FrontendFoundationController.php](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L3259-L3273)
- **What happens:** Whenever a developer or tester logs in via the `/login` dev helper (`POST /dev/session-login`), lines 3259–3273 execute:
  ```php
  TenantSubscription::firstOrCreate(
      ['tenant_id' => $tenant->id],
      [
          'plan_code' => 'dentra_pro',
          'status' => SubscriptionState::ACTIVE,
          'effective_from' => now()->subDays(10),
          'expires_at' => now()->addDays(25),
          'entitlements' => [
              'max_users' => 25,
              'max_doctors' => 10,
              'max_branches' => 5,
          ],
          'subscription_version' => 1,
      ]
  );
  ```
- **Result:** The local clinic (`Dentra Manila Dental Center`, `tenant_id = 1`) was seeded directly with `plan_code = 'dentra_pro'` and `status = 'active'` expiring `2026-12-17`, and `HandleInertiaRequests::formatPlanLabel('dentra_pro')` formats any `plan_code` containing `'pro'` as **`Pro Plan`** (`Pro Plan Active · 23 days left · 6 / 25 seats`).

#### Cause 2 (Central Provisioning Fallback): `TenantProvisioningService::provisionFromCentralAssertion` Defaults Missing `plan_code` to `'clinic-pro'` and Treats `'trial'` / `'past_due'` Commercial Status as Provisionable
- **File:** [app/Domains/Tenant/Services/TenantProvisioningService.php](file:///home/zendrick/projects/Clinic/app/Domains/Tenant/Services/TenantProvisioningService.php#L86-L103)
- **What happens:**
  1. In [XoftwareOAuthController.php](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L496), when a new Xoftware X organization owner logs in via OIDC, DENTRA provisions the clinic if `in_array($assertion['commercial_status'], ['active', 'trial', 'past_due'], true)`.
  2. In [TenantProvisioningService.php](file:///home/zendrick/projects/Clinic/app/Domains/Tenant/Services/TenantProvisioningService.php#L87), if the Central entitlement assertion omits `plan_code`, line 87 defaults to:
     ```php
     $planCode = (string) ($assertionData['plan_code'] ?? 'clinic-pro');
     ```
  3. Furthermore, in [CentralEntitlementClient.php](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CentralEntitlementClient.php#L226-L240), if Central returns an entitlement assertion for a **trial** of the Pro tier (where `plan_name` contains `'Pro'` or features include `'emr'` / `'clinic_billing'`), `$planCode` is resolved as `'clinic-pro'`.
  4. In [HandleInertiaRequests.php](file:///home/zendrick/projects/Clinic/app/Http/Middleware/HandleInertiaRequests.php#L405-L418) and [AppShellLayout.tsx](file:///home/zendrick/projects/Clinic/resources/js/Layouts/AppShellLayout.tsx), `plan_label` is derived purely from `formatPlanLabel($planCode)` (`"Pro Plan"`), which does **not** distinguish between **`Pro Plan (Trial — Unpaid)`** (`status = 'trial'`) vs. **`Pro Plan (Active Paid)`** (`status = 'active'`)!

#### Cause 3 (Unpaired Local OIDC Login Fallback): `reconcileExistingTenantSubscriptionFromLogin` Trusts OIDC `orgClaim['plan_code']` as `SubscriptionState::ACTIVE` When M2M Pairing Is Offline
- **File:** [app/Http/Controllers/Auth/XoftwareOAuthController.php](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L878-L899)
- **What happens:** When `satellite_pairing_trusts` is empty (unpaired local environment) and an OIDC login carries an organization claim with `plan_code = 'pro'` or `'clinic-pro'`, lines 887–896 create a `TenantSubscription` with `status => SubscriptionState::ACTIVE` without checking whether the organization's `subscription_status` / `commercial_status` in the claim is `'trial'`, `'pending_payment'`, or `'unpaid'`.

### 1.3 Required Distinction Across All 9 Subscription & Payment States

Before we modify any subscription code in Phase Eight, here is the authoritative 9-state matrix that DENTRA and Xoftware X must enforce:

| # | Commercial / Payment State | Central `commercial_status` | DENTRA `SubscriptionState` | Displayed UI Badge (`plan_label` + `status`) | Paid Feature Authorization (`clinic_billing`, `packages`) | Clinical Write Access |
|---|---|---|---|---|---|---|
| **1** | **Free / No Subscription** | `none` / `free` | Denies provisioning (`ERR_NO_CLINIC_ENTITLEMENT`) or bounded 14-day `TRIAL` | `No Active Plan` / `Free Trial` | Denied on Free; Trial explicitly labeled `Trial` | Blocked if no plan |
| **2** | **Trial (Unpaid)** | `trial` | `SubscriptionState::TRIAL` | **`Trial Plan (Unpaid Trial)`** (Never display as paid `Pro Plan Active`) | Trial-scoped only until `expires_at` (14 days max) | Allowed during valid trial window |
| **3** | **Active Paid** | `active` (with verified payment) | `SubscriptionState::ACTIVE` | **`Starter Plan · Active`** or **`Pro Plan · Active`** | Starter: Core Clinical only; Pro: Full Billing + Packages + Multi-Branch | Allowed |
| **4** | **Pending Payment / Checkout Incomplete** | `pending_payment` / `incomplete` | **Must NOT provision as `ACTIVE`** (Deny or hold in `PENDING_PAYMENT` / Read-Only) | **`Pending Payment`** | **DENIED** | **Blocked** until payment confirmed |
| **5** | **Payment Failed** | `payment_failed` | `SubscriptionState::GRACE_PERIOD` (if in grace) or `SUSPENDED` | **`Payment Failed · Action Required`** | Grace period only; blocked when suspended | Grace window only |
| **6** | **Past Due** | `past_due` | `SubscriptionState::GRACE_PERIOD` | **`Past Due · Grace Period`** | Allowed only until `grace_period_ends_at` | Allowed only until `grace_period_ends_at` |
| **7** | **Cancelled** | `cancelled` / `canceled` | `SubscriptionState::CANCELLED` (or `ACTIVE` until paid period end `expires_at`) | **`Cancelled (Access until <date>)`** or **`Cancelled · Read-Only`** | Active until paid `expires_at`, then Read-Only | Blocked after `expires_at` |
| **8** | **Expired** | `expired` | `SubscriptionState::EXPIRED` | **`Expired · Read-Only Mode`** | **DENIED (Read-Only + Data Export Only)** | **Blocked (`403 READ_ONLY_MODE`)** |
| **9** | **Suspended** | `suspended` | `SubscriptionState::SUSPENDED` | **`Suspended · Read-Only Mode`** | **DENIED (Read-Only Only)** | **Blocked (`403 READ_ONLY_MODE`)** |

---

## 2. Phase Nine — Complete Xoftware X to DENTRA Integration Verification Checklist (Sections A–G)

This checklist governs the end-to-end integration tests between Xoftware X (Central Identity & Commercial Authority) and DENTRA (Clinical Satellite), including the mandatory **Unpaid Account Test**.

### A. Account Creation & Identity Verification
- [ ] **INT-A01:** Register a new user account in Xoftware X without completing payment.
- [ ] **INT-A02:** Verify email and identity requirements in Xoftware X.
- [ ] **INT-A03:** Create an organization in Xoftware X and verify the `owner` / `org_owner` account-to-organization relationship and immutable `organization_uuid`.

### B. Subscription & Payment State Verification (The Unpaid Account Test)
- [ ] **INT-B01 (CRITICAL — Unpaid Account Test):** With an account/organization created in Xoftware X **where payment has NOT been completed**:
  - Inspect Xoftware X's Central subscription record and `/api/v1/satellite/entitlements/assert` response.
  - Verify whether Xoftware X emits `authorized: false` (`ERR_NO_CLINIC_ENTITLEMENT`), `commercial_status: 'pending_payment'`, or `commercial_status: 'trial'`.
  - Verify that logging into DENTRA with this unpaid account **never** displays `Pro Plan Active` as if a paid subscription were purchased.
- [ ] **INT-B02:** Confirm Starter (`clinic-starter`) vs. Pro (`clinic-pro`) vs. Enterprise (`clinic-enterprise`) plan codes, seat limits (`max_users`, `max_doctors`), branch limits (`max_branches`), and feature entitlements (`clinic_billing`, `emr`, `queue`, `appointments`, `patient_management`, `reports`, `data_export`).

### C. Organization Provisioning
- [ ] **INT-C01:** Verify JIT organization provisioning in DENTRA (`TenantProvisioningService::provisionFromCentralAssertion`) binds `tenants.xoftware_org_id` strictly to the verified Central `organization_uuid` (never by name or slug).
- [ ] **INT-C02:** Verify initial `Branch`, `TenantMembership` (`role = 'org_owner'`), and `BranchMembership` creation.
- [ ] **INT-C03:** Verify workforce invitation acceptance (`/invitations/workforce/{token}/accept`) maps invited Central users to their designated local role (`doctor`, `staff`, `admin`) and assigned branches.

### D. OIDC Authentication (Authorization Code + PKCE S256)
- [ ] **INT-D01:** Initiate login from DENTRA (`GET /auth/xoftware-redirect`) and verify `response_type=code`, `code_challenge_method=S256`, `code_challenge`, `state`, and `nonce` are generated and stored in server session (`xoftware_oauth_states`).
- [ ] **INT-D02:** Verify callback (`GET /auth/xoftware-callback`) validates `state`, exchanges `code` + `code_verifier` at Central `/oauth/token`, and validates ID Token JWS signature, `iss`, `aud`, `exp`, and cryptographic `nonce` (`XoftwareJwtValidator`).
- [ ] **INT-D03:** Verify `external_identities` mapping (`issuer = 'xoftware_x'`, `subject = sub`) and account-linking collision guard (`AccountLinkingRequiredException`).

### E. Entitlement Synchronization & Webhook Security
- [ ] **INT-E01:** Verify signed M2M entitlement assertions (`CentralEntitlementClient::assertEntitlements`) using Ed25519 request signing (`X-Satellite-Deployment`, `X-Satellite-Timestamp`, `X-Satellite-Nonce`, `X-Satellite-Signature`) and JWS response verification.
- [ ] **INT-E02:** Verify inbound subscription webhook (`POST /api/v1/webhooks/xoftware`) signature verification (`webhook.security`), replay protection, and MySQL idempotency.
- [ ] **INT-E03:** Verify monotonic version ordering (`subscription_version`): out-of-order or stale webhooks/logins must never overwrite a newer authoritative subscription version (`AuthoritativeSubscriptionVersionOrderingTest`).
- [ ] **INT-E04:** Verify anti-privilege extension: offline snapshots older than 14 days without Central sync (`last_synced_at > 14 days`) fail closed to `SubscriptionState::EXPIRED`.

### F. Authorization (RBAC + Verification + Access Mode + Subscription)
- [ ] **INT-F01:** Verify Central's `clinical_role` claim never independently grants local clinical privileges (`XoftwareOAuthController` line 476); dentists provisioned via SSO start with an **UNVERIFIED** `DentistProfile` until verified by an authorized clinic administrator.
- [ ] **INT-F02:** Verify Verified Dentist in `team_based` mode has full access to DCC, Clinical Workspace, Odontogram, SOAP Notes, Treatment Ledger, Appointments, Patients, and Follow-Up, while Unverified Dentist is blocked from clinical execution.
- [ ] **INT-F03:** Verify All-in-One Access Mode (`solo_practice`) enables the owner/admin clinician to perform both administrative and clinical workflows without bypassing tenant isolation or audit logging.
- [ ] **INT-F04:** Verify Starter plan gates `clinic_billing` and `packages` (`403 PLAN_UPGRADE_REQUIRED`) while Pro plan unlocks them.

### G. Failure & Recovery Scenarios
- [ ] **INT-G01:** Invalid or tampered JWT signature -> Rejected (`401` / redirect `/login?error=INVALID_TOKEN`).
- [ ] **INT-G02:** Expired ID token or mismatched `nonce` / `state` -> Rejected (`NONCE_MISMATCH` / `INVALID_OAUTH_STATE`).
- [ ] **INT-G03:** User with zero authorized organizations and no pending invitation -> Fail-closed denial (`NO_AUTHORIZED_TENANT` — never falls back to granting `staff` access).
- [ ] **INT-G04:** Organization without active Clinic X entitlement -> Fail-closed denial (`ERR_NO_CLINIC_ENTITLEMENT`).
- [ ] **INT-G05:** Locally suspended or revoked workforce member attempting OIDC login -> Denied (never silently reactivated by OIDC login).
- [ ] **INT-G06:** Duplicate or delayed webhook delivery -> Idempotently ignored without duplicate state mutation.
- [ ] **INT-G07:** Central service unreachable during login/assertion -> Graceful fail-closed handling (`IDP_UNREACHABLE`).
- [ ] **INT-G08:** Subscription upgrade (`Starter` -> `Pro`), downgrade (`Pro` -> `Starter`), expiry (`Active` -> `Expired` Read-Only), and cancellation (`Active` -> `Cancelled`).
