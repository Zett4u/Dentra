# 02 — STAFF INVITATION TO ACCOUNT LIFECYCLE: ARCHITECTURE & IMPLEMENTATION

**Subsystem:** Staff Onboarding, Activation, Password Establishment & Authentication  
**Status:** IMPLEMENTED & FULLY VERIFIED  

---

## 1. Overview & Workflow

The complete staff onboarding lifecycle enables clinic administrators to invite doctors and staff members, allows invitees to inspect the invitation, establish their full name and secure password, finalize their account, and immediately log in using their credentials.

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Clinic Administrator
    participant Clinic as DENTRA Clinic Admin (/app/admin/staff)
    participant DB as DENTRA Database
    participant Mail as Transactional Mail Service
    actor Staff as Invited Staff Member
    participant Setup as Setup Endpoint (/invitations/workforce/setup)
    participant Auth as DENTRA Login (/login)

    Admin->>Clinic: Creates invitation (email, role, branch, preset, capabilities)
    Clinic->>DB: Stores WorkforceInvitation (status: pending, token_hash, expires_at +7d)
    Clinic->>Mail: Dispatches invitation email with secure token link
    Admin->>Clinic: Staff appears in Directory & Invitations tab (Pending)

    Staff->>Clinic: Opens /invitations/workforce/{token}
    Clinic->>DB: Verifies token hash, status, expiration, and tenant binding
    Clinic->>Staff: Redirects to /login?notice=workforce_invitation_ready (Setup Card Displayed)

    Staff->>Setup: Submits first_name, last_name, password, password_confirmation
    Setup->>DB: Begins DB Transaction:<br/>1. Verifies token validity<br/>2. Resolves or creates User account<br/>3. Hashes password securely (bcrypt / Argon2id)<br/>4. Creates active TenantMembership & BranchMembership<br/>5. Creates DentistProfile (unverified) if doctor<br/>6. Sets WorkforceInvitation status: accepted
    Setup->>Staff: Logs in user & redirects to authorized workspace (/app/dcc or /app/staff)

    Staff->>Auth: Subsequent sign-ins via email & password or Xoftware X SSO
```

---

## 2. Invariants & Governance Rules

1. **Role Immutability During Activation:** The invited user cannot change or escalate their assigned role, operational preset, or capability overrides during setup. The attributes assigned by the administrator in `WorkforceInvitation` are authoritative.
2. **Single-Use Cryptographic Tokens:** When an invitation is accepted, its status transitions to `accepted`, recording `accepted_by_user_id` and `accepted_at`. Re-submitting the token yields HTTP 302 redirect with `INVITATION_ACCEPTED` error.
3. **Account Compatibility & Anti-Duplication:** If an invited email already exists in `users` (e.g. from an existing clinic or pre-registered account), the system updates that account and binds it to the new clinic tenant without fabricating duplicate records.
4. **Password Policy Enforcement:** Local passwords must have a minimum of 8 characters and include mixed-case letters and numbers. Passwords are encrypted with Laravel's default bcrypt/Argon2id hashing.

---

## 3. Endpoints & Route Definitions

| Method | Endpoint | Handler | Description |
|---|---|---|---|
| `POST` | `/app/foundation/invitations` | `FrontendFoundationController::storeInvitation` | Dispatches staff invitation with assigned role and branch access. |
| `GET` | `/invitations/workforce/{token}` | `FrontendFoundationController::showWorkforceInvitation` | Validates token and flashes invitation context to session. |
| `POST` | `/invitations/workforce/setup` | `FrontendFoundationController::setupWorkforceAccount` | Finalizes staff account, hashes password, activates memberships, logs in user. |
| `POST` | `/login` | `XoftwareOAuthController::directLogin` | Direct authentication supporting email + password and Central SSO fallback. |

---

## 4. Database Schema Impact

- **`workforce_invitations`:**
  - `status`: Transition from `'pending'` to `'accepted'` (or `'revoked'` / `'expired'`).
  - `accepted_by_user_id`: Foreign key referencing `users.id`.
  - `accepted_at`: Timestamp of activation completion.
- **`tenant_memberships`:**
  - `status`: `'active'`.
  - `role`: Preserved from invitation (`doctor`, `staff`, `admin`, `branch_admin`).
- **`branch_memberships`:**
  - Active branch memberships generated for all branches specified in `invitation.branch_ids`.
