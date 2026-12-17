# WS1-021 — Dominguez Pre-Migration Backup, Restore, Rollback & 15-Point Checklist

**Status:** **`NO-GO` FOR LIVE CUTOVER — PROCEDURE & CHECKLIST PREPARED ONLY**  
**Scope:** Authorized runbook structure for future cutover once WS3 Gates A–F, Owner Option C + RA 10173 DPA/PIA sign-offs pass.

---

## 1. Pre-Cutover Backup & Restore Verification Procedure

1. Verify automated off-host R2 backup health (`OFFHOST_REPLICATION_ENABLED=true`, latest age-encrypted snapshots present in R2 bucket `xsoftware-prod-backups` with `SHA256SUMS` verification and independent clean-host restore proof).
2. Capture a fresh synchronous pre-cutover encrypted logical dump + storage snapshot of both `dentra_prod` (currently `0` tenants/users/patients) and `xoftware_prod`, verify local SHA-256 manifests, and replicate pre-cutover archives before touching destination DB or volumes.
3. Freeze staging Tenant #27 mutations during the approved cutover window (`maintenance mode`), compute pre-extraction selective Scope A row counts and `sha256` manifest (`patients=241` or owner-reconciled final baseline), and run:
   - `php artisan clinical-attachments:rescan` on extracted staging attachment bundle (using `clamav` container) so `visit_attachments id=12` (and any new clean uploads) carries `scan_status='clean'` + verified `sha256`.
   - `php artisan dentra:migration:prepare-production --rehearsal --dry-run ...` against an isolated disposable rehearsal DB first.

---

## 2. Deterministic Cutover & Rollback Plan

- **Forward Execution (Only After Explicit Owner + WS3 Gate Sign-Off):**
  - Run `dentra:migration:prepare-production --authorize-production --force` with explicit `MIGRATION_SOURCE_*` and distinct `MIGRATION_DEST_*` env keys, explicit `--identity-map` mapping `Dominguez` `xoftware_org_id` + staff `usr_<uuid>` subjects (`0` fabricated credentials), and `--manifest-out` (`0600`).
  - Run post-cutover verification (`detectCollisions()`, `verifyRelationalIntegrity()`, `verifyVisitAttachmentsOnDisk()` checking `scan_status='clean'` + SHA-256 parity).
- **Immediate Rollback Sequence (On Any Gate Failure or Post-Cutover Defect):**
  1. Immediately restore `dentra_prod` MySQL & storage from the verified pre-cutover baseline dump (`dentra_prod` pre-Dominguez snapshot) rather than issuing ad-hoc `DELETE` statements against trigger-protected `security_audit_events`.
  2. Switch active proxy/container slot back to previous immutable release digest (`--rollback` container image tag + Redis cache flush on `dentra_prod_` only) and verify `/up` HTTP `200`, `0` leaked tenant rows, and intact Xoftware X `xoftware_prod` state.

---

## 3. Mandatory 15-Point Pre-Cutover Sign-Off Checklist (Gate-Gated)

| # | Gate / Requirement | Owner | Current Status (`2026-12-17`) |
| :---: | :--- | :--- | :--- |
| 1 | `Xoftware_X` hardened `WS3-002` (`89eef47`) promoted to `xoftwarex.com` (`GATE-A-XWX`) | WS2 | `BLOCKED` (pending WS2 prod rollout) |
| 2 | `DENTRA` hardened `WS1-021` (`CR-2026-12-17-03` + `CR-2026-12-17-02`) built as immutable image with ClamAV sidecar and promoted (`GATE-A-DEN`) | WS1 + WS2 | `WS1_CODE_READY / PROD_DEPLOY_PENDING` |
| 3 | `security_audit_events` model guard + MySQL `BEFORE UPDATE/DELETE` triggers active on target `dentra_prod` | WS1 + WS2 | `MIGRATION_READY_UNDEPLOYED` |
| 4 | Clinical attachment quarantine + `clamav` sidecar healthy (`clamdcheck.sh`) in `dentra_prod` | WS1 + WS2 | `COMPOSE_READY_UNDEPLOYED` |
| 5 | Owner Google SSO + TOTP MFA + `platform:super-admin:provision` completed on `xoftwarex.com` (`GATE-B-ID`) | Owner + WS2 | `BLOCKED` |
| 6 | Live M2M Ed25519 satellite pairing, `S256` OIDC, lease & webhook verification (`GATE-C-M2M`) | WS1 + WS2 + WS3 | `BLOCKED` |
| 7 | R2 off-host backups enabled, clean-host restore drill & alert webhook verified (`GATE-D-INFRA`) | WS2 + Ops | `BLOCKED` |
| 8 | Philippine RA 10173 DPO filing, Clinic DPA, PIA, external pentest & ISO evidence complete (`GATE-E-GOV`) | Owner + WS3 + Legal | `BLOCKED` |
| 9 | Joint synthetic authenticated ecosystem acceptance passed (`GATE-F-ACC`) | WS1 + WS2 + WS3 | `BLOCKED` |
| 10 | Written Owner/Clinic selection of **Option C (`SCOPE_A_ONLY`)** recorded | Owner | `PENDING` |
| 11 | Explicit Clinic review & written confirmation for duplicate `email_lookup_hmac` charts (`358, 359, 370, 371` non-auto-merge policy) | Owner / Clinic | `PENDING` |
| 12 | All 11 destination cryptographic keys verified distinct from staging source keys (zero key reuse) | WS2 / Ops | `PENDING` |
| 13 | Staging `visit_attachments` (including `id=12`) ClamAV-scanned `clean` with SHA-256 recorded | WS1 + Ops | `PENDING` |
| 14 | Synchronous pre-cutover encrypted backup + clean restore verified | WS2 / Ops | `PENDING` |
| 15 | Signed **Dominguez Migration Manifest** approved by Owner + WS3 before running `--authorize-production` | Owner + WS3 | `NO-GO` |
