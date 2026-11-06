# DENTRA V2 — PATIENT PORTAL PHASE 9 ARCHITECTURE CONTRACT
**Workstream**: WS1 — DENTRA V2 Clinic Repository (`/home/zendrick/projects/Clinic`)  
**Directive**: Preserve the Approved Invitation-Only, Clinic-Scoped Patient Portal Architecture  
**Date**: 2026-11-06  
**Implementation Status**: **NOT STARTED / DEFERRED TO PHASE 9 (Database Schema & Unlink Contract Preserved in Core)**

---

## 1. Scope & Honest Classification

Per the owner's directive, the public/patient-facing **Patient Portal**, **Before-and-After Clinical Progress Timeline**, **Smile Studio Camera Preview**, **AI Treatment Explanations**, **Clinic-Owned Online Payment Gateways**, and **Facebook Messenger Integration** are **deferred to Phase 9+**. They are **NOT** implemented in this core-completion run and must not be claimed as completed.

However, the foundational database tables (`patient_portal_invitations`, `patient_portal_delegations`), security invariants (`TenantRelationshipInvariantService`, `PatientPortalService`), and authorization rules (`CapabilityResolver` `patient_portal.self_view`, `patient_portal.delegated_view`) are already preserved in the repository so Phase 9 can be built without breaking tenant isolation.

---

## 2. Mandatory Anti-Marketplace & Competing-Clinic Rules

DENTRA serves competing dental clinics. The Phase 9 Patient Portal must strictly obey the following business and security constraints:

1. **No Public Clinic Marketplace or Directory**:
   - The Patient Portal must **never** display a list of other DENTRA dental clinics, "find a dentist near you" search, clinic rankings, promotions, or cross-clinic referrals.
2. **No Unrestricted Public Patient Sign-Up Claiming Clinical Records**:
   - A member of the public cannot visit a global DENTRA sign-up page, type their email or phone number, and automatically claim or aggregate clinical charts across clinics.
3. **Clinic-Specific, Invitation-Controlled Activation Only**:
   - A patient's online portal access is always initiated by **their specific dental clinic** (`tenant_id`) for **their specific patient chart** (`patient_id`) inside that clinic.
   - If the same real-world person is treated at **Clinic A** and **Clinic B**, their clinical records (`patients.id` in Clinic A vs. `patients.id` in Clinic B) remain 100% separate and scoped to each respective clinic.
4. **Patients Are Never Created as Workforce Members**:
   - Linking a portal `user_id` to a `patients` row grants **only** `patient_portal.self_view` for that single `Patient` record in that `tenant_id`.
   - It must **never** create a workforce `TenantMembership` (`admin`, `doctor`, `staff`) or grant access to `/app/patients`, `/app/dcc`, `/app/staff/dashboard`, or other patients' records.

---

## 3. Existing Preserved Schema & Invariants in Repository

The following database structures and domain services are already present and tested in `tests/Feature/Patient/PatientPortalTest.php` and `tests/Feature/Patient/PatientTenantIsolationTest.php`:

1. **`patient_portal_invitations` (`App\Models\PatientPortalInvitation`)**:
   - Columns: `id`, `tenant_id`, `patient_id`, `email_lookup_hmac`, `token_hash` (SHA-256 hash; raw token is never stored in DB or serialized), `status` (`pending`, `accepted`, `expired`, `revoked`), `expires_at`, `accepted_at`, `invited_by_user_id`, `accepted_by_user_id`.
   - Invariant: `TenantRelationshipInvariantService::verifyPortalInvitation($tenantId, $patient->tenant_id)` rolls back the transaction and logs a critical security event if a cross-tenant patient is ever referenced.
2. **`patient_portal_delegations` (`App\Models\PatientPortalDelegation`)**:
   - Supports parent/guardian access to a pediatric or dependent patient chart within the same clinic (`tenant_id`, `guardian_user_id`, `dependent_patient_id`, `scope`, `status`, `expires_at`, `revoked_at`).
   - Invariant: `TenantRelationshipInvariantService::verifyPortalDelegation($tenantId, $dependentPatient->tenant_id)` enforces strict single-tenant boundaries.
3. **Portal Account Unlinking & Revocation (`App\Domains\Patient\Services\PatientPortalService::unlinkUser`)**:
   - Allows authorized clinic staff/admins to immediately unlink a patient's `user_id` (`patients.user_id = null`), revoke all active guardian delegations for that patient, and invalidate cached capabilities without deleting any clinical history.

---

## 4. Approved 9-Step Phase 9 Patient Portal Activation Flow

When Phase 9 is scheduled for implementation, it must follow this exact contract:

1. **Step 1 — Clinic-Initiated Invitation**:
   - An authorized staff member, doctor, or administrator in Clinic $T$ clicks **"Invite to Clinic Portal"** on an existing `Patient` record ($P$) that has a verified email address or mobile number on file.
2. **Step 2 — Single-Use Cryptographic Token Generation**:
   - The server generates a 256-bit cryptographically random token, stores only `hash('sha256', $rawToken)` in `patient_portal_invitations.token_hash` scoped to `(tenant_id = T, patient_id = P)`, revokes any prior pending invitation for $(T, P)$, and sets a strict expiration window (e.g., 72 hours).
3. **Step 3 — Clinic-Branded Delivery**:
   - The invitation email/SMS is sent bearing **Clinic $T$'s branding** (never generic marketplace branding) with a clinic-scoped redemption URL (`/portal/{tenantSlug}/invite/{rawToken}`).
4. **Step 4 — Token Verification & Replay Prevention**:
   - When the patient opens the link, the server hashes the presented token, looks up `patient_portal_invitations` where `tenant_id = T`, `status = 'pending'`, and `expires_at > now()`, and rejects expired, revoked, or replayed tokens (`410 Gone` / `403 Forbidden`).
5. **Step 5 — Patient Identity Verification Factor**:
   - Before binding credentials, the patient must verify a secondary demographic factor from chart $P$ (e.g., Date of Birth + last 4 digits of registered mobile phone) with strict rate limiting (`throttle:5,15`).
6. **Step 6 — Patient Authentication Credential Binding**:
   - The patient authenticates via patient-scoped credentials (email/password or Google OIDC) strictly isolated from Central workforce OIDC/SSO.
7. **Step 7 — Atomic Chart Binding**:
   - Inside a database transaction locked via `lockForUpdate()`, the server sets `patients.user_id = $portalUser->id` on chart $P$, marks the invitation `status = 'accepted'`, `accepted_at = now()`, `accepted_by_user_id = $portalUser->id`, and emits a PHI-scrubbed `patient_portal.invitation_accepted` audit event.
8. **Step 8 — Strictly Scoped Portal Session**:
   - The patient portal session is bound exclusively to `(tenant_id = T, patient_id = P)` (plus any explicitly active `PatientPortalDelegation` dependents in Clinic $T$). The patient can view only their own appointments, clinic-approved treatment summaries, and official receipts issued by Clinic $T$.
9. **Step 9 — Clinic-Controlled Revocation**:
   - Clinic $T$ retains full authority to revoke portal access at any time via `PatientPortalService::unlinkUser($patient, $actor, $reason)`, which immediately terminates the portal user's access to chart $P$ while preserving 100% of Clinic $T$'s clinical and financial records.

