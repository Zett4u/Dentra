# DENTRA V2 — Module 2.4 Security Review

**Document ID:** `docs/testing/DENTRA_MODULE2_4_SECURITY_REVIEW.md`
**Phase:** Module 2.4 — Phase J (Comprehensive Code, Config & Boundary Security Review)
**Date:** `2026-11-25`
**Scope Covered:** Module 2.4 `InvoiceShow.tsx` + `InvoiceShow.test.tsx` edits, Auth/OIDC, Tenant & Branch isolation, RBAC & Dentist verification, Webhooks/Ed25519, Medical Documents, Security Headers/Cookies, Rate Limiting, CORS, Docker/Nginx configs.

---

## 1. Change-Level Security Assessment (`InvoiceShow.tsx` & Tests)

- **Critical / High Defects:** **`0` found.**
- `InvoiceShow.tsx` changes strictly normalize TypeScript prop types and client-side number formatting (`resolveInvoiceFinancials`), preserving backend-authoritative `balance_due` whenever present and never exposing secrets or altering server-side billing calculations, CSRF tokens, or authorization checks (`allowRecordPayment`, `allowVoidInvoice`, `resolvedReadOnly`).
- Re-tested POS payment guards (`PosFinancialIntegrityTest` `6/6`, `FinancialIntegrityIncidentTest` `8/8`): duplicate submission prevention, overpayment blocking, voided-invoice block, cross-tenant payment denial, and zero unintended mutations on read/email all **PASSED**.

---

## 2. Application & Domain Security Controls (Locally Verified)

| Security Control | Verification Source | Observed Result | Status |
|---|---|---|---|
| **Tenant & Branch Isolation** | `TenantIsolationTest` (`4/4`), `BranchIsolationTest` (`3/3`), `PatientDirectoryTest` (`19/19`), `MedicalDocumentSecurityTest` (`6/6`) | Cross-tenant queries fail closed (`403`/`404`); unassigned branch rejected; path traversal blocked; client-supplied tenant inputs ignored. | **VERIFIED PASS** |
| **OIDC PKCE, State & Role Spoofing** | `XoftwareSSOFlowTest` (`15/15`), `Module1AuthOnboardingSubscriptionTest` (`6/6`) | PKCE S256, state/nonce mismatch rejected, `azp` enforced, clinical role claims never grant local clinical privileges without dentist verification. | **VERIFIED PASS** |
| **Dentist Verification & RBAC** | `DentistCredentialGovernanceTest` (`3/3`), `Module2ContextRbacVerificationEntitlementsTest` (`7/7`), `ClinicWorkforceManagementTest` (`12/12`) | Unverified dentists blocked (`403`) in `team_based`; self-verification denied; GET logout never terminates session. | **VERIFIED PASS** |
| **Webhook HMAC / Ed25519 & Version Ordering** | `WebhookSecurityTest` (`15/15`), `SatelliteEd25519WebhookTest` (`2/2`), `AuthoritativeSubscriptionVersionOrderingTest` (`10/10`) | Missing/invalid headers (`400`/`403`), bad signatures & drift `>300s` (`401`), Redis + MySQL idempotency, stale subscription downgrades/reactivations blocked. | **VERIFIED PASS** |
| **Browser Security Headers & Session Cookies** | `SecurityHeadersTest` (`2/2`), `SecurityHeaders.php`, `config/session.php` | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `CSP`, `Permissions-Policy`, HSTS on HTTPS, `http_only=true`, `secure=true`, `same_site=strict`. | **VERIFIED PASS** |
| **Dev Session Auth Guard** | [`FrontendFoundationController.php:3675-3678`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L3675-L3678) | `/dev/session-login` returns `404` unless `APP_ENV in ['local','testing'] && APP_DEBUG === true`. | **VERIFIED SAFE IN CODE** *(Live staging runtime check pending)* |
| **Zero Secret Exposure** | Checked staged/working tree diff & env handling | Zero real passwords, private keys, JWTs, or patient PII written to reports or Git commits. | **VERIFIED** |

---

## 3. Investigated Security & Hardening Gaps Requiring Attention

1. **Solo Practice Capability Policy Mismatch (`FlexibleOperationsModeAndAllInOneDoctorTest` `3` failures):**
   - Observed `3` PHPUnit failures (`all_in_one_doctor` returning `false` on `queue.manage`/`billing.write` and receptionist `call-next` returning `403` in solo practice) vs `Module2ContextRbacVerificationEntitlementsTest::tc_mod02_03` passing (`100%`). Indicates policy/test divergence between older solo-practice fixtures and current hardened `CapabilityResolverService` / `QueueController` gates — needs targeted triage **without weakening** `team_based` dentist verification guarantees.
2. **Nginx vs. Laravel Header Overlap (`docker/nginx/default.conf:10-62` vs `SecurityHeaders.php`):**
   - Nginx sets `X-Frame-Options "SAMEORIGIN"` and `X-XSS-Protection "1; mode=block"`, conflicting with Laravel `DENY` / `0` headers, and SSE `add_header X-Accel-Buffering no;` drops inherited server-level headers in Nginx. Recommend harmonizing under staging/infra PR.
3. **Default Wildcard CORS (`config/cors.php` unpublished; `allowed_origins: ['*']`):**
   - Acceptable only when `supports_credentials = false` for public health endpoints, but should be restricted to trusted origins (`clinicstaging.xoftwarex.com`, Central origin) before production hardening.
4. **Live Staging Controls (`NOT VERIFIED` Without External Access):**
   - Live Traefik TLS cert/HTTPS enforcement, Dokploy secret hygiene, `/dev/session-login` `404` HTTP test on `clinicstaging.xoftwarex.com`, and live Xoftware X JWK/webhook verification remain unexecuted.
