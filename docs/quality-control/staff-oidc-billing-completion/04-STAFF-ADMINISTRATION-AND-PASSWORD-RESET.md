# 04 — STAFF ADMINISTRATION: EDIT & PASSWORD RESET IMPLEMENTATION

**Module:** Clinic Administration (`/app/admin/staff`)  
**Components:** `MemberDetailDrawer.tsx`, `Staff.tsx`, `FrontendFoundationController.php`, `ClinicAdminWorkspaceService.php`  
**Status:** IMPLEMENTED & FULLY VERIFIED  

---

## 1. Overview of Capabilities

Clinic Administrators and Owners now have full management authority over staff records in `/app/admin/staff`:
1. **Full Member Editing:**
   - First Name & Last Name.
   - Verified Email Address (with cross-tenant uniqueness check).
   - Phone Number & Workforce Code.
   - Clinic Role (`org_owner`, `admin`, `branch_admin`, `doctor`, `staff`).
   - Staff Sub-Category (`dentist`, `receptionist`, `clinic_manager`, `administrative_staff`, etc.).
   - Operational Preset (`all_in_one`, `doctor_only`, `team_based`, `reception_only`, `custom`).
   - Permitted Branches & Primary Default Branch.
   - Delegable Capability Overrides (non-clinical permissions).
2. **Identity-Aware Password Reset:**
   - **Local Password Users:** Administrative action generates a single-use, 60-minute password reset token (`Password::broker()->createToken($user)`) and sends a branded transactional email via `ClinicTransactionalMail`.
   - **OIDC-Only Users:** System clearly displays an external identity indicator and rejects password resets with a 422 response explaining that credentials belong to Xoftware X and must be recovered through Xoftware X.

---

## 2. API Contract & Implementation

### Endpoint: `PATCH /app/foundation/members/{userId}`
Updates member profile and clinic assignments.

#### Validated Request Body:
```json
{
  "first_name": "Maria Clara",
  "last_name": "Santos-Reyes",
  "email": "maria.reyes@clinic.test",
  "phone": "+639171234567",
  "workforce_code": "WF-REC-001",
  "role": "staff",
  "staff_category": "administrative_staff",
  "operational_preset": "team_based",
  "primary_branch_id": 2,
  "branch_ids": [1, 2],
  "capability_overrides": {
    "billing.view": true,
    "queue.manage": true
  }
}
```

#### Security Checks:
- Requires `org_owner`, `admin`, or `branch_admin` standing.
- Clinic Owner protection: non-owners cannot alter an Owner.
- Branch Manager scope: can only alter staff within their assigned branch.
- Prevent self-escalation: users cannot elevate their own role or capabilities.
- Email uniqueness: validates `email_lookup_hmac` across all users before updating.

---

### Endpoint: `POST /app/foundation/members/{userId}/reset-password`
Initiates secure password reset.

#### Response for Local Credential Staff (HTTP 200):
```json
{
  "success": true,
  "is_oidc_only": false,
  "email_sent": true,
  "message": "Password reset instructions have been dispatched to user@clinic.test."
}
```

#### Response for OIDC-Only Staff (HTTP 422):
```json
{
  "success": false,
  "is_oidc_only": true,
  "message": "This account authenticates exclusively through Xoftware X Single Sign-On. External credentials cannot be reset from DENTRA. Please instruct the user to manage their credentials through the Xoftware X Identity Provider."
}
```

---

## 3. UI Implementation Details

### `MemberDetailDrawer.tsx`:
- Added editable `input-member-email` field.
- Added Authentication & Password Management card:
  - If `member.is_oidc_only`: renders blue info card with testid `oidc-member-notice` explaining Central SSO governance.
  - If local/hybrid: renders card with testid `local-member-password-management` and button `btn-reset-password-{id}`.
  - Provides inline success (`password-reset-success`) or error (`password-reset-error`) alerts.

### `Staff.tsx`:
- Team Member column renders authentication badges:
  - `Xoftware X SSO` (tone: sky) for OIDC-only users (`data-testid="auth-badge-{id}"`).
  - `Local` (tone: slate) for local-password users.
