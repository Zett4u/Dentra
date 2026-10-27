# Architectural Gate Decision: RI-01.1 Verification, Contract Reconciliation, and RI-02 Readiness

**Document Reference:** `docs/decisions/RI-01-1-GATE-DECISION.md`  
**Author:** Principal Software Architect, Laravel Security Engineer, OIDC Integration Engineer, SaaS Subscription Architect, QA Lead  
**Date:** October 28, 2026  
**Decision Status:** **APPROVED / PASS (READY FOR RI-02)**  
**Target Repository:** DENTRA (`/home/zendrick/projects/Clinic`)  
**Authority Reference:** Xoftware X Satellite Integration Contract (`/home/zendrick/projects/Xoftware_X`)

---

## 1. Context & Gate Mission

Following the completion of Release Iteration 01 (RI-01), which reported 167 passing tests and zero failures, this structured **RI-01.1 Review** was conducted to independently reproduce all reported test results, verify database test safety fail-closed mechanisms, reconcile architectural contracts against the authentic Xoftware X reference codebase, resolve scope conflicts regarding clinical AI, and prepare a test-first backlog for RI-02.

---

## 2. Gate Evaluation Matrix

| Gate Criteria | Evaluation Standard | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| **1. Source Preservation** | Git status, branch history, and backups verified. Zero uncommitted work lost. Xoftware X kept 100% read-only. | Both `master` (`03cc66b`) and `sprint0/audit-and-foundation` (`13ac149`) pushed to remote GitHub repo (`Zett-xoftwarex/Dentra.git`). Checkpoint tag `checkpoint-pre-ri-01` verified. Xoftware X verified completely untouched (0 changes). | **PASS** |
| **2. Database Test Isolation** | Fail-closed test safety guard prevents destructive operations against non-disposable databases or remote hosts. | `tests/TestCase.php::enforceSafeTestDatabase` verified and strengthened to reject remote cloud/production host patterns (`rds.amazonaws.com`, `cloudsql`, `prod-`, `staging-`). Re-validated via `TestDatabaseSafetyGuardTest` (6 passed, 29 assertions). | **PASS** |
| **3. Test Reproducibility** | Full regression executed independently against disposable MySQL 8.4 container. | Executed in `dentra-s0-php82` against `dentra-s0-mysql` (`clinic_v2_testing`).<br>Claimed: 167 passed, 693 assertions.<br>**Reproduced: 168 passed, 0 failures, 701 assertions (29.72s, exit code 0).**<br>Tenant isolation suite: 22 passed, 0 failures, 59 assertions (14.02s). | **PASS** |
| **4. Residual Security Tracking** | Remaining architectural or implementation risks identified, documented, and tracked. | Tracked in `RI-01-1-INDEPENDENT-VERIFICATION.md` and `SUBSCRIPTION-AUTHORITY-CORRECTION.md`. Specifically: residual direct status write in `WebhookController::processBusinessEvent` documented with transition design; worker test process environment propagation fixed. | **PASS** |
| **5. OIDC Contract Reconciliation** | Authentication endpoints, signing algorithms, and claim requirements match real Xoftware X implementation. | Reconciled in `OIDC-CONTRACT-RECONCILIATION.md`. Authoritative token endpoint confirmed as `/oauth/token`. Signing confirmed as EdDSA (Ed25519 OKP). Replay defense confirmed via code, state, and nonce; confirmed Xoftware X ID tokens do **not** contain `jti`. | **PASS** |
| **6. Webhook vs. Entitlement Authority** | Clear separation: Webhook = change notification; Signed Assertion = authoritative subscription state. | Formalized in `SUBSCRIPTION-AUTHORITY-CORRECTION.md`. Transition designed from direct payload status writes to asynchronous assertion fetching via `/api/v1/satellite/entitlements/assert`. | **PASS** |
| **7. Clinical & AI Scope Consistency** | Unsupported autonomous clinical AI features and unapproved insurance claims removed. | Removed autonomous cavity detection, autonomous X-ray interpretation, and autonomous treatment planning from `RI-02-TO-RI-09-EXECUTION-PLAN.md` and `APPROVED-XOFTWARE-DENTRA-BOUNDARIES.md`. Retained AI Smile Studio as educational/illustrative only requiring dentist review. | **PASS** |
| **8. RI-02 Readiness** | Detailed, test-first backlog with adversarial test cases. | Detailed backlog and adversarial testing matrix (TI-20 through TI-34) formalized in `RI-02-IMPLEMENTATION-READY-BACKLOG.md`. | **PASS** |

---

## 3. Findings & Remediation Register

For every finding identified during the RI-01.1 audit, the table below documents the actual file, relevant method, observed behavior, risk, and implemented/recommended correction:

### Finding 1: Incomplete Hostname Rejection in Database Safety Guard
- **File:** [`tests/TestCase.php`](file:///home/zendrick/projects/Clinic/tests/TestCase.php)
- **Method:** `enforceSafeTestDatabase()`
- **Observed Behavior:** Guard checked for `'prod.'` (dot-delimited), but did not catch hyphenated cloud endpoints like `prod-db.internal.clinic.app` or cloud provider suffixes like `cloudsql`.
- **Risk:** Potential connection to a production or staging replica if configured erroneously in CI/CD.
- **Implemented Correction:** Added prohibited fragments: `'prod-'`, `'production-'`, `'staging-'`, `'live-'`, `'.cloudsql.'`, `'.rds.amazonaws.com'`, and added corresponding unit tests in [`TestDatabaseSafetyGuardTest.php`](file:///home/zendrick/projects/Clinic/tests/Unit/Security/TestDatabaseSafetyGuardTest.php).
- **Status:** **RESOLVED & VERIFIED**

### Finding 2: Worker Sub-process Database Environment Leak in Tests
- **File:** [`tests/Feature/Patient/ChartNumberTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Patient/ChartNumberTest.php)
- **Method:** `test_concurrent_patient_creation_maintains_strict_chart_number_monotonicity()`
- **Observed Behavior:** Sub-processes spawned via `proc_open` defaulted to `127.0.0.1` because `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` were not propagated in `$workerEnv`.
- **Risk:** Concurrency tests failing inside Docker containers or attempting to bind to local ports.
- **Implemented Correction:** Propagated all parent database environment variables to worker subprocesses.
- **Status:** **RESOLVED & VERIFIED**

### Finding 3: Missing Default for `tenant_memberships.joined_at` Under Strict MySQL
- **File:** [`app/Models/TenantMembership.php`](file:///home/zendrick/projects/Clinic/app/Models/TenantMembership.php)
- **Method:** `booted()` hook
- **Observed Behavior:** MySQL error 1364 occurred when creating memberships without explicit `joined_at` timestamp.
- **Risk:** Database insert failures during test runs or runtime membership provisioning.
- **Implemented Correction:** Added Eloquent `creating` hook setting default `joined_at = now()` and `status = 'active'`.
- **Status:** **RESOLVED & VERIFIED**

### Finding 4: Residual Direct Subscription Mutation in Webhook Controller
- **File:** [`app/Http/Controllers/Api/V1/WebhookController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php)
- **Method:** `processBusinessEvent()`
- **Observed Behavior:** Lines 105–151 directly mutate `TenantSubscription.status` from the webhook payload string.
- **Risk:** Violates the principle that webhooks are unasserted notifications; out-of-order webhooks could overwrite newer states; lacks cryptographic assertion guarantees.
- **Transitional Correction (RI-01.1):** Payload strings are strictly validated against the `SubscriptionState` enum (unrecognized strings rejected).
- **Target Architecture (RI-03 / RI-08):** Webhook acknowledgment will trigger an asynchronous `SyncTenantSubscriptionJob` that pulls a signed JWS assertion from `/api/v1/satellite/entitlements/assert`.
- **Status:** **TRANSITION DESIGNED & DOCUMENTED**

### Finding 5: Bogus ID-Token `jti` Requirement in Prior Drafts
- **File:** `docs/architecture/OIDC_INTEGRATION_DESIGN.md` (superseded by `OIDC-CONTRACT-RECONCILIATION.md`)
- **Observed Behavior:** Prior drafts mandated that Xoftware X ID tokens must contain a `jti` claim and that DENTRA must reject tokens lacking `jti`.
- **Risk:** Xoftware X ID tokens do **not** contain `jti` (anti-replay is enforced via authorization code, state, and nonce). Enforcing `jti` would cause all valid logins from Xoftware X to fail closed.
- **Correction:** Clarified in `OIDC-CONTRACT-RECONCILIATION.md` and `RI-02-IMPLEMENTATION-READY-BACKLOG.md` that ID tokens without `jti` must be accepted if code, state, and nonce verify. `jti` is reserved for M2M assertions, offline leases, and webhook JWS tokens.
- **Status:** **RECONCILED & DOCUMENTED**

### Finding 6: Unapproved Clinical AI Scope & Regulatory Liabilities
- **File:** `docs/planning/RI-02-TO-RI-09-EXECUTION-PLAN.md`
- **Observed Behavior:** Previous backlog items included autonomous AI cavity detection, autonomous dental X-ray interpretation, and automated dental diagnosis.
- **Risk:** Legal liability (unauthorized practice of dentistry without a licensed dentist), regulatory non-compliance, and scope violation of the capstone project.
- **Correction:** Removed all autonomous diagnostic and clinical AI features. Retained **AI Smile Studio** strictly as an educational and illustrative patient-facing cosmetic visualizer, requiring explicit licensed dentist review and approval for any resulting treatment planning.
- **Status:** **RESOLVED & DOCUMENTED**

---

## 4. Formal Gate Decision

### **DECISION: APPROVED / PASS**

All eight completion criteria for RI-01.1 have been satisfied:
1. Source preservation and Git backups are verified and pushed to remote GitHub.
2. Fail-closed test database isolation is strengthened and verified.
3. Test suite reproducibility is proven with 168 passing tests (0 failures, 701 assertions) on disposable MySQL 8.4.
4. Remaining security concerns are comprehensively documented and tracked.
5. OIDC contract inconsistencies have been reconciled against the real Xoftware X codebase.
6. Webhook vs. entitlement authority boundaries are clearly defined.
7. Clinical scope conflicts have been eliminated.
8. RI-02 implementation backlog is test-first and implementation-ready.

### Authorized Next Step:
Engineering may now proceed with the implementation of **RI-02 (OIDC Relying-Party Integration)** following the tasks and adversarial tests defined in [`docs/planning/RI-02-IMPLEMENTATION-READY-BACKLOG.md`](file:///home/zendrick/projects/Clinic/docs/planning/RI-02-IMPLEMENTATION-READY-BACKLOG.md).
