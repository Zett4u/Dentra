# WS1-023 (12) — Cross-Workstream Reconciliation (`WS1` · `WS2` · `WS3`)

**Baseline Anchors:**
- **WS1 (`DENTRA`):** `/home/zendrick/projects/Clinic-ws1-023` (`feat/ws1-023-dentra-security-parity`, branched from `56f829a`, code+image commit `93864c9044be82e06e86867df25d33161705946a`)
- **Legacy Repo (`Clinic` @ `3b8ad96`):** Preserved completely untouched.
- **Deferred Workstream (`Clinic-messenger`):** Preserved completely untouched (excluded by policy until post-Dominguez authorization).
- **Staging `Tenant #27`:** Untouched.
- **WS2 (`Xoftware_X` @ `bf9b82d331ef99e7e703bc68dd83225073ba5814`):** Audited strictly read-only (`git status` clean, zero modifications).

---

## 1. Change Request Closure Status

| CR / Task | Cross-Workstream Scope | Previous State (`WS3-004`) | `WS1-023` Verified Engineering State | Live Deployment Status |
| :--- | :--- | :--- | :--- | :--- |
| **`CR-2026-12-17-05`** | Adopt `clamav/clamav@sha256:6499b2b6...` (`0` CRIT/HIGH Trivy) + `cap_drop=[ALL]` + 5 caps + `no-new-privileges:true` + `2500M` | `proposed` (open `17` HIGH CVEs on `dentra_prod_clamav`) | **Engineering & Compose parity implemented + empirically verified** (prod & staging Compose + 20-case matrix + live ClamAV E2E pass) | **Pending WS2 + Owner maintenance window** |
| **`GATE-A-DEN`** | Reconciled release, full DENTRA PHPUnit, Vitest/Vite, audits, UI E2E w/ real ClamAV, image digests | `CONDITIONALLY_ACCEPTED` | **All isolated engineering gates verified PASS** (`1,286/1,286` PHPUnit, `69/69` Vitest, `1/1` Chromium ClamAV E2E, `101` migrations/`86` tables, `0` composer/npm advisories) | **Engineering Ready (`WS3-005` review queued)** |
| **`GATE-A-XWX`** | Isolated verification of `Xoftware_X @ bf9b82d` (`WS2-075` readiness) | `CONDITIONALLY_ACCEPTED` | **Frontend `46/46` Vitest + `tsc` + Composer/npm audits + `13/13` health-monitor scenarios PASS**; PHPUnit suite executed read-only (`see 05-FULL-PHPUNIT-RESULTS.md`) | Live `WS2-075` promotion pending Owner approval |
| **`GATE-B-ID` / `GATE-C-M2M`** | Owner Google SSO + TOTP MFA -> M2M Ed25519 pairing + `XOFTWARE_INTEGRATION_ENABLED=true` | `BLOCKED` | **Still `BLOCKED`** (requires interactive Owner login/MFA on `xoftwarex.com` + live pairing) | Unchanged (`false`) |
| **`GATE-D-INFRA`** | Clean-host decrypt & restore drill of live `.age` prod archives + R2 off-host gate | `BLOCKED` | **Still `BLOCKED`** (`OFFHOST_REPLICATION_ENABLED=false` preserved; clean-host procedure documented) | Unchanged (`false`) |
| **`GATE-E-GOV`** | Philippine RA 10173 DPO/DPA/PIA + ISO internal audit + external pentest | `BLOCKED` | **Still `BLOCKED`** (legal/governance & third-party pentest outside WS1 engineering scope) | Unchanged |
| **`DOM-MIG-PREP`** | Dominguez `Tenant #27` cutover | **`NO-GO (PROHIBITED)`** | **Remains `NO-GO`** until Gates A–F pass, staging rescan runs against live hardened `clamd`, and Owner signs Migration Manifest | **Untouched** |
