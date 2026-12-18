# WS1-023 — Baseline & Ecosystem Reconciliation

- **Workstream:** WS1 (`DENTRA V2`)
- **Active Branch / Worktree:** `/home/zendrick/projects/Clinic-ws1-023` -> `feat/ws1-023-dentra-security-parity` (branched from `56f829a`)
- **Remote Origin (`Dentra`):** `https://github.com/Zett4u/Dentra.git`

## 1. Repository & Worktree Snapshot (Observed Read-Only)

| Component | Path | Branch | Expected -> Verified Commit | Dirty State | Role in WS1-023 |
|---|---|---|---|---|---|
| DENTRA WS1-023 (Mutable) | `/home/zendrick/projects/Clinic-ws1-023` | `feat/ws1-023-dentra-security-parity` | Branched from `56f829a` (`be0a6e2` + WS1-022 docs) | Clean at branch creation | Active WS1-023 engineering |
| DENTRA WS1-021/022 | `/home/zendrick/projects/Clinic-ws1-021` | `feat/ws1-021-dentra-production-readiness` | `be0a6e2` (`docs` head `56f829a`) | Clean | Preserved baseline |
| DENTRA Original Dirty Repo | `/home/zendrick/projects/Clinic` | `feature/dentra-notification-center` | `3b8ad96` | `214` dirty entries | Preserved untouched |
| DENTRA Messenger (Deferred) | `/home/zendrick/projects/Clinic-messenger` | `feat/patient-clinic-messenger` | `48bb7bb` | `37` dirty entries | Strictly deferred & untouched |
| Xoftware X (WS2-075) | `/home/zendrick/projects/Xoftware_X` | `feat/ws3-002-security-remediation` | `bf9b82d331ef99e7e703bc68dd83225073ba5814` | Clean | Read-only WS2 inspection & isolated test execution |

## 2. Authoritative Prior Baselines Verified
- **WS1-021 (`483ff8d7cd9321027fe45435cbc631e8c3fccc48`):** Attachment quarantine + ClamAV integration, `security_audit_events` immutability triggers, dependency remediation, migration preflight.
- **WS1-022 (`be0a6e237fc0857b8f792d59a9972cfa0b66db04` / `56f829a`):** DENTRA production promoted (`https://clinic.xoftwarex.com`, `dentra_prod`, `9/9` healthy containers), `OP-DEN-01/02/03` closed/verified, live read-only probe `/up -> 200`. Full PHPUnit & frontend suites were not rerun after `be0a6e2`.
- **WS2-074 (`e884d338bbc51a14de0c8f447633c85735b3b929`):** Xoftware X live production (`https://xoftwarex.com/api/v1/health -> 200`), `SESSION_ENCRYPT=true`, audit table triggers/grants.
- **WS2-075 (`bf9b82d331ef99e7e703bc68dd83225073ba5814`):** Shared remediation introducing `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8` (`0` CRITICAL/HIGH Trivy, `cap_drop: [ALL]` + 5 justified caps + `no-new-privileges:true`), `ops/backup-monitoring/check-prod-health.sh` updates (`5/5` Python tests PASS), and `CR-2026-12-17-05` for WS1 parity.
- **WS3-004 (`58bbc5a`):** Both live platforms conditionally accepted; `Tenant #27` `NO-GO`; Messenger deferred.

## 3. Environment Note & Workspace Boundaries
- Local WSL Docker (`29.9.3`), Node (`v22.21.1`), npm (`11.16.0`), and Python (`3.10.12`) are operational locally for isolated builds, Trivy scans, Playwright E2E, and PHPUnit/Vitest suites.
- Workstation restart locked `~/.ssh/agent.sock` (`hostinger_antigravity_v2` requires passphrase), so remote VPS SSH is omitted (`WS1-023` prohibits production modifications; live read-only HTTP health probes `/up` and `/api/v1/health` succeeded).
- Dominguez `Tenant #27` remains strictly untouched; billing, Maya Vault, `XOFTWARE_INTEGRATION_ENABLED`, and `OFFHOST_REPLICATION_ENABLED` remain `false`.

## 4. Open Engineering Findings Addressed by WS1-023
1. **ClamAV Parity (`CR-2026-12-17-05` / `RSK-06`):** Upgrade DENTRA `docker-compose.production.yml` and align staging `docker-compose.dokploy.yml` to `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8` with `cap_drop: [ALL]`, `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]`, `security_opt: [no-new-privileges:true]`, `expose: ["3310"]`, and empirical validation.
2. **20-Case Functional Scanner Matrix:** Verify all 20 upload/scan/download/outage/restart/authorization paths in `ClinicalAttachmentMalwareScanTest` + real isolated ClamAV.
3. **Full DENTRA Application Security Review & Post-Patch Regression:** Audit Auth/OIDC, Authorization/Tenancy, API/Validation, Audit, and Infra; execute complete PHPUnit, `tsc`, Vitest, Vite build, Pint, Composer/npm audits, and isolated Playwright E2E with real ClamAV.
4. **Cross-Workstream Coordination (`WS2` & `WS3`):** Execute `Xoftware_X` full PHPUnit + Vitest + health-monitor checks read-only in isolated Docker, audit DENTRA migrations & DR readiness, and deliver `13-WS3-005-HANDOFF.md`.
