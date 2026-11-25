# DENTRA V2 — Module 2.5 to Module 3 Development Transition Plan

**Document ID:** `docs/testing/DENTRA_MODULE2_5_MODULE3_DEVELOPMENT_TRANSITION_PLAN.md`
**Phase:** Module 2.5 — Workstream G (Authorized Release & Development Roadmap)
**Date:** `2026-11-25`
**Module 3 Status:** **`STRICTLY LOCKED — DO NOT START BEFORE STAGING ACCEPTANCE`**

---

## 1. Completed Baseline Foundations

- **Module 1 (Auth, OIDC PKCE, Onboarding & Commercial Subscription Safety):** Human Approved; verified locally.
- **Module 2 + 2.1 (Tenant/Branch Isolation, RBAC, Dentist Verification UI/API Gate, All-in-One Solo Practice, Subscription Gates):** Human Approved (Local Acceptance); verified locally.
- **Modules 2.4 / 2.4.1 / 2.4.2 Stabilization:** `InvoiceShow` TS2339 fixed (`tsc` exit `0`), solo-practice & Follow-Up test discrepancies reconciled cleanly, Redis fallback log cooldown (`300s`) applied, Nginx/Laravel headers aligned, explicit non-wildcard `config/cors.php` added, `entrypoint.sh` DB fail-fast hardened, and all `10` legacy baseline failures audited.

---

## 2. Staging Prerequisites Before Unlocking Module 3 (`Module 2.6 -> Module 2.7`)

1. **Module 2.5 Owner Decision & Packaging Sign-off:**
   - Decide hybrid local password vs. strict SSO-only policy (`DirectLoginAndLogoutTest`).
   - Authorize Commit 4a (`6` app/infra), Commit 4b (`13` test), Commit 4c (`docs`), external archive of `98` PNGs, and `git push origin staging`.
2. **Module 2.6 Controlled Staging Preparation (External Access Required):**
   - `BLK-STG-02`: Execute pre-deploy `dentra_staging` `mysqldump` + `app_storage` tarball + scratch restore validation on VPS.
   - `BLK-STG-03`: Verify & renew synthetic `QA-CLINIC-A`/`C` subscriptions via Central (`staging.xoftwarex.com`) if expired.
   - `BLK-STG-04` & `BLK-STG-05`: Verify Dokploy env (`APP_DEBUG=false`, `LOG_STACK=daily`, `TRUSTED_PROXIES`, `CORS_ALLOWED_ORIGINS`), Traefik HTTPS/HSTS, `php -m | grep redis`, worker/scheduler health, and `/dev/session-login` -> `404`.
3. **Module 2.7 Staging Deployment & Owner UAT (`clinicstaging.xoftwarex.com`):**
   - Deploy approved `staging` SHA cleanly; execute full Owner UAT across all 9 legacy workflows, roles, subscription states, and 6 viewports using [`DENTRA_MODULE2_4_OWNER_UAT_RUNBOOK.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_4_OWNER_UAT_RUNBOOK.md).

---

## 3. Protected Legacy Workflows (`PAR-01`..`PAR-26` — Non-Negotiable Preservation)

Every future Module 3+ change must preserve zero regressions across:
1. Patient Directory & Encrypted Registration (`PAR-01`, `PAR-02`)
2. Dentist Assignment, Transfer & Release Guards (`PAR-03`..`PAR-06`)
3. 7-Tab Patient Record & Avail Package Rule (`PAR-07`)
4. Calendar Views, Fixed/Open-Time Scheduling & Self-Confirmation (`PAR-08`..`PAR-11`)
5. Reception Queue, Walk-In Slip & Zero-PHI TV Display (`PAR-12`..`PAR-14`)
6. Doctor Command Center Live Chair Operations (`PAR-15`)
7. Clinical Encounter Workspace, SOAP Notes, FDI Odontogram, 11-Col Digital Index Card & 5-Attachment Limit (`PAR-16`..`PAR-20`)
8. Opt-In Visit Completion, Packages, POS Billing/BIR Invoices & Admin-Only Void/Refund (`PAR-21`..`PAR-25`)
9. 6-Tab Follow-Up Center & Availability Portal (`PAR-26`)

---

## 4. Sequential Module Development Order (Post-Staging Acceptance)

Per [`DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md):
1. **Next Unlock — Module 3 (Patients Domain & Acceptance `TC-MOD03-01..05`):** Execute module-by-module browser + MySQL parity acceptance and any scoped Module 3 refinements once staging gate clears (`depends on staging UAT sign-off`).
2. **Followed Sequentially By:** Module 4 (Calendar `TC-MOD04-01..02`) -> Module 5 (Reception/Zero-PHI Display `TC-MOD05-01..02`) -> Module 6 (DCC `TC-MOD06-01`) -> Module 7 (Clinical Workspace `TC-MOD07-01..04`) -> Module 8 (Opt-in Complete Visit, Packages & Billing `TC-MOD08-01..03`) -> Module 9 (Follow-Up Center `TC-MOD09-01`) -> Module 10 (Admin & Post-Admin Regression `TC-MOD10-01`) -> Module 11 (30-Step E2E Clinic Journey `TC-MOD11-01`).

---

## 5. Dependency & Authorization Boundaries

- **Can proceed independently right now (documentation/review):** Project Owner review of Module 2.5 manifest, Owner policy choice on hybrid password vs. SSO-only (`DirectLoginAndLogoutTest`), provisioning external PNG archive destination.
- **Requires explicit Owner authorization:** Git commits (`4a`/`4b`/`4c`), `git push`, Dokploy staging deploy (`Module 2.6/2.7`), and unlocking `Module 3`.
- **Requires External Infra / WS2 Coordination:** Live `dentra_staging` backup/restore, live Xoftware X (`staging.xoftwarex.com`) subscription renewal & OIDC/JWKS/M2M verification.
