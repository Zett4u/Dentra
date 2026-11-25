# DENTRA V2 — Module 2.6.1 Security & Financial Integrity Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_1_SECURITY_AND_FINANCIAL_INTEGRITY.md`
**Phase:** Module 2.6.1 — Phase 5 (Post-Regression Security & Forensic Database Revalidation)
**Date:** `2026-11-25`

---

## 1. Security Boundary Revalidation Summary

| Security Domain | Verification Evidence | Result |
|---|---|---|
| **Tenant & Branch Isolation** | `TenantIsolationTest`, `BranchIsolationTest`, `PatientTenantIsolationTest`, `QueueWorkerTenantIsolationTest`, `Module2ContextRbacVerificationEntitlementsTest`, `DirectLoginAndLogoutTest` (`cross_tenant_denied` + `404` on foreign patient) | **VERIFIED PASS** |
| **Role, Permission & Dentist Verification** | `AuthorizationPolicyTest`, `ClinicRoleAndCapabilityTest`, `DentistCredentialGovernanceTest`, `FlexibleOperationsModeAndAllInOneDoctorTest` (`8/8`), Playwright `PW-MOD02-02..06` (`6` viewports) | **VERIFIED PASS** |
| **Subscription & Commercial Entitlements** | `Module1AuthOnboardingSubscriptionTest`, `CapabilityResolverTest`, `SubscriptionEffectiveAccessTest`, `ThreeClinicAuthoritativeIntegrationTest`, `P0ExpiredReadOnlyAndNavigationStabilityTest`, Playwright `PW-MOD01-03..04` & `PW-MOD02-05` | **VERIFIED PASS** |
| **Hybrid Auth Session & Audit Security** | `DirectLoginAndLogoutTest` (`10/10`), `XoftwareSSOFlowTest` (`15/15`): session regeneration on login, CSRF regeneration & session invalidation on `POST /logout`, `Cache-Control: no-store`, `throttle:20,1` (`429`), Central SSO/owner/platform local-password block, `security_audit_events` recorded | **VERIFIED PASS** |
| **CORS, OWASP Headers, Nginx, Entrypoint & Redis Cooldown** | `SecurityHeadersTest` (`DENY`, `nosniff`, `0`, CSP, non-wildcard `config/cors.php`), `nginx -t` (`0`), `entrypoint.sh` DB fail-fast `exit 1`, `RedisStreamFallbackLoggingTest` (`1/1`), `laravel.log` `1.5M` (`5157` lines) | **VERIFIED PASS** |
| **Secret & Debug Scan** | Inspected `git diff` across all `9` Group 4a files + `config/cors.php`: `0` hardcoded credentials, tokens, `dd()`, `dump()`, or `console.log` statements | **CLEAN (`0` findings)** |

---

## 2. Protected Forensic Database Records (`clinic_v2_testing` — Read-Only Check)

Executed immediately after the full `900`-test PHPUnit run (`clinic_v2_phpunit_test` remained strictly isolated):

| Record | Exists | `updated_at` | Observed Row SHA-256 Digest | Baseline Parity |
|---|---|---|---|---|
| `invoices.id = 5` | **YES** | `2026-11-24 07:29:18` | `4471b90b661a8bf73e800a60c102d71c299e5c474ae62c12e6281f279684aba5` | **EXACT MATCH** |
| `invoice_items.id = 3` | **YES** | `2026-11-24 07:29:18` | `43190e0f71dca2bc7a71f4881ccde30308b9c520d3048b495c22e023c47d0771` | **EXACT MATCH** |
| `payment_transactions.id = 3` | **YES** | `2026-11-24 07:29:18` | `61b8df4cec89ced8fa442aed3059a7b63c719ff2dfa8853b14b0c7309f3be7e5` | **EXACT MATCH** |
| `package_payments.id = 3` | **YES** | `2026-11-24 07:29:18` | `9366c41f3eb1dc55975a27bec80f6826a35dc6ba27ec81bda82148423fd24fce` | **EXACT MATCH** |
| `patient_packages.id = 1` | **YES** | `2026-11-24 07:29:18` | `ec4c782b7935e6e8d0150569a015db5ddb3fe2388342bfea57e388ffa3600f9d` | **EXACT MATCH** |
| `patient_visits.id = 25` | **YES** | `2026-11-24 07:29:18` | `6cf63bd97ac3a9464901644f72fa2684e18ffaa44ddc59d6b35c3cdab28a28c` | **EXACT MATCH** |
| `security_audit_events.id = 4451` | **YES** | `2026-11-24 07:29:19` | `348d24dfb0b921399f5566802f11dc1f58d58e26dff3cbd36ea57dd9a7196d2b` | **EXACT MATCH** |

- **`invoices.id = 5` Invariant Check:** `INV-20261124-0001 | total=30.00 | paid=30.00 | balance=0.00 | payment_status=paid | invoice_status=finalized | payment_transactions=1`.
- **`98` Evidence PNG SHA-256 Check:** `MANIFEST_ENTRIES=98 MISSING=0 MISMATCHES=0`.
