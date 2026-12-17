# Owner Provisioning & MFA Verification Status (Phase D)

**Status:** BLOCKED_ON_OWNER_ACTION_AND_VPS_SSH

---

## 1. Observed Live Preconditions & Blockers

1. **Interactive Owner Google SSO + TOTP MFA Enrollment (`https://xoftwarex.com`):**
   - Requires the human owner's live Google OAuth sign-in and TOTP MFA enrollment in the Xoftware X dashboard; this cannot and must not be automated or bypassed.
2. **Production VPS Shell Access (`srv2107308` / `187.124.139.188`):**
   - Standard non-interactive probe `ssh -o BatchMode=yes -o ConnectTimeout=5 hostinger-dokploy 'echo SSH_OK'` failed with `root@187.124.139.188: Permission denied (publickey)`.
   - Aligns with the blocker previously documented in WS2's `WS2-073-FINAL-REPORT.md`.

---

## 2. Exact Owner & Operator Steps Required on Production VPS

Once interactive SSH / console access is available AND the owner has completed Google SSO + TOTP MFA enrollment on `https://xoftwarex.com`:

1. **Verify/Provision Super Admin (`Xoftware_X` container `xwx_prod_app`):**
   ```bash
   php artisan platform:super-admin:provision --email="<owner-email>"
   ```
   (Confirm `users.is_platform_super_admin=1`, `mfa_enabled=1`, `two_factor_confirmed_at IS NOT NULL`, `status='active'`.)
2. **Verify Xoftware X System Registration:**
   Confirm `systems` table has `code='clinic'` (`api_base_url='https://clinic.xoftwarex.com/api/v1'`) with live OIDC client registration (`client_id`, exact HTTPS `redirect_uri=https://clinic.xoftwarex.com/auth/xoftware-callback`, public PKCE `S256` without requiring client secret).
3. **Verify `BILLING_SELF_SERVICE_ENABLED=false` & `MAYA_VAULT_ENABLED=false`** remain unchanged on Xoftware X production.
4. **Do NOT touch Dominguez Staging Tenant #27** or staging clinical archives.
