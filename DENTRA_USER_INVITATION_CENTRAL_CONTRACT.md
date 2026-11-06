# DENTRA V2 — WORKFORCE INVITATION & XOFTWARE X CENTRAL CONTRACT

**Date:** 2026-11-06  
**WS1 Repository:** `/home/zendrick/projects/Clinic`  
**WS2 Identity & Commercial Authority:** Xoftware X Central (`/home/zendrick/projects/Xoftware_X`)

---

## 1. Identity & Onboarding Separation

DENTRA V2 strictly separates three distinct identity/account lifecycles:

1. **Clinic Business Onboarding (Central → DENTRA Satellite Provisioning):**
   - Clinic owners create an organization and subscribe to a DENTRA plan (`dentra_starter`, `dentra_pro`, etc.) in Xoftware X Central.
   - Central maps the organization's immutable UUID to `tenants.xoftware_org_id` and syncs subscription entitlements (`TenantSubscription`).
2. **Clinic Workforce Onboarding (Central Identity + DENTRA Clinical/Branch Authorization):**
   - Doctors, receptionists, dental assistants, administrative staff, and branch managers authenticate exclusively through Xoftware X Central OIDC/PKCE (`GET /auth/xoftware-redirect` → `GET /auth/xoftware-callback`).
   - DENTRA never creates independent workforce passwords, never exposes a public staff self-registration page, and never creates duplicate `User` records when an existing Central account joins a second clinic.
3. **Clinic-Owned Patient Registration:**
   - Patients are clinic-owned clinical records (`patients` table encrypted with AES-256-GCM + blind HMAC lookup), never Central organization members.

---

## 2. DENTRA Workforce Invitation Lifecycle (`workforce_invitations`)

### 2.1 Schema & Cryptographic Token Security
Implemented in [`database/migrations/2026_01_01_000064_create_workforce_invitations_and_extend_team_tables.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_01_01_000064_create_workforce_invitations_and_extend_team_tables.php) and [`app/Models/WorkforceInvitation.php`](file:///home/zendrick/projects/Clinic/app/Models/WorkforceInvitation.php):

- `uuid`: Public immutable invitation identifier.
- `tenant_id`: Strictly bound to the inviting clinic tenant.
- `email_ciphertext` / `email_lookup_hmac` / `email_masked`: AES-256-GCM encrypted email + blind HMAC-SHA256 index (`EMAIL_LOOKUP_KEY_V1`).
- `role`: Local clinic role (`admin`, `branch_admin`, `doctor`, `staff`).
- `staff_category`: Sub-category (`receptionist`, `dental_assistant`, `administrative_staff`, `clinic_manager`, `dentist`).
- `branch_ids` & `primary_branch_id`: Permitted operational branches within the clinic.
- `license_number` & `specialization`: Optional initial PRC credential metadata for invited doctors (stored as **unverified** until explicit admin review).
- `capability_overrides`: Optional delegable non-clinical capability overrides.
- `token_hash`: `SHA-256` digest of the 64-character single-use cryptographic token (raw token is never stored in the database).
- `status`: `pending`, `accepted`, `revoked`, `expired`.
- `expires_at`: 7 days from creation or last resend.

### 2.2 Seat & Plan Quota Reservation
Before creating an invitation (`POST /app/foundation/invitations`), [`FrontendFoundationController::storeInvitation()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php) verifies:
- Subscription state is `active` or `trial` (invitations are blocked with `403 SUBSCRIPTION_RESTRICTED` during `grace`, `expired`, `suspended`, or `none`).
- `reserved_seats` (`active TenantMemberships + pending non-expired WorkforceInvitations`) `< max_users` (`422 SEAT_QUOTA_EXCEEDED`).
- If `role === 'doctor'`, `reserved_doctor_seats` `< max_doctors` (`422 DOCTOR_QUOTA_EXCEEDED`).

### 2.3 Transactional Email Dispatch
- Dispatched post-commit via [`TransactionalEmailService::dispatchWorkforceInvitationEmail()`](file:///home/zendrick/projects/Clinic/app/Domains/Notification/Services/TransactionalEmailService.php) and tracked in `notification_deliveries` (`event_type = 'workforce.invitation'`, `resource_type = 'workforce_invitation'`).

### 2.4 Acceptance & OIDC Claim Reconciliation
A pending invitation is bound and accepted through either of two verified paths:
1. **Explicit Token Acceptance (`POST /invitations/workforce/{token}/accept`):**
   - Requires an authenticated Central-backed user (`auth` middleware).
   - Verifies token exists (`404`), is not revoked (`422`), is not already accepted (`422`), and is not expired (`422`).
   - Strictly verifies `hash_equals($invitedEmail, $authenticatedUserEmail)` (`403 INVITATION_EMAIL_MISMATCH` if another user attempts to claim the token).
   - Creates/updates `TenantMembership` (`status = 'active'`), `BranchMembership` for `branch_ids`, and for doctors an **unverified** `DentistProfile` (`verification_status = 'unverified'`, `can_prescribe = false`).
2. **Automatic OIDC Login Reconciliation ([`XoftwareOAuthController::resolveTenantAndRole()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php)):**
   - When a user logs in via Xoftware X Central OIDC with an active organization claim matching `tenants.xoftware_org_id`, DENTRA checks for any pending valid `WorkforceInvitation` matching `email_lookup_hmac` in that tenant and applies the invited `role`, `staff_category`, `branch_ids`, `primary_branch_id`, and unverified `DentistProfile`, marking the invitation `accepted`.

---

## 3. WS2 Central ↔ WS1 DENTRA Satellite M2M Invitation Sync Specification

While Xoftware X Central currently exposes user-authenticated (`auth:api`) organization invitation endpoints (`POST /api/v1/organizations/{uuid}/invitations`), Central's `organization_invitations` table only stores coarse organization roles (`owner`, `admin`, `member`) and does not store clinic branch assignments, staff categories, or PRC credential metadata.

To support optional outbound M2M synchronization from DENTRA to Central (`central_invitation_uuid`), the following contract is defined for WS2:

- **Endpoint:** `POST /api/v1/satellite/organizations/{xoftware_org_id}/invitations`
- **Authentication:** `X-Satellite-Signature` HMAC-SHA256 (`services.xoftware_x.webhook_secret`)
- **Request Payload:**
  ```json
  {
    "satellite_product": "dentra",
    "satellite_invitation_uuid": "9c8e4b10-...",
    "email": "dr.miguel.santos@metrodental.ph",
    "first_name": "Miguel",
    "last_name": "Santos",
    "org_role": "member",
    "expires_at": "2026-11-13T15:00:00Z"
  }
  ```
- **Security Invariant:** Even when Central emits `clinical_role` or `role` in OIDC tokens, DENTRA's local `TenantMembership`, `BranchMembership`, and `DentistProfile` remain the sole authoritative source for clinical and branch permissions.

