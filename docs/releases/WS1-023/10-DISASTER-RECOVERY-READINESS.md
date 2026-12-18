# WS1-023 (10) — Disaster Recovery Readiness & Clean-Host Guardrails

**Audit Scope:** Cross-platform DR readiness across DENTRA (`dentra_prod`) and Xoftware X (`xoftware_prod`) prior to Dominguez provisioning or clinical cutover.  
**Operational Guardrail:** **`OFFHOST_REPLICATION_ENABLED="false"`** preserved; zero live VPS backup or restore mutations executed.

---

## 1. Current Verified Snapshot Baseline (`srv2107308`, Cited from `WS2-075` Read-Only Audit `2026-12-17T19:00Z`)

| Platform Stack | Latest Verified Backup Snapshot | Artifacts Verified (`SHA256SUMS OK`) | Encryption & Key Custody | Off-Host R2 Replication |
| :--- | :--- | :--- | :--- | :--- |
| **`dentra-prod`** (`WS1-022` + cron `18:05Z`) | `20261217T172714Z` / `20261217T180501Z` | DB (`21,511` B), Storage (`12,826` B) | `age` public key on VPS; private identity offline escrow only | **Disabled (`REPLICATION_DISABLED_LOCAL_ONLY`)** |
| **`xoftware-prod`** (`WS2-074` + cron `18:10Z`) | `20261217T150646Z` / `20261217T181001Z` | DB (`2,847,172` B cron: `2,889,744` B), Storage (`1,088,598` B), Config (`5,334` B) | Same `age` public-key encryption model | **Disabled (`REPLICATION_DISABLED_LOCAL_ONLY`, `R2_AUTH=OK`)** |
| **`infrastructure`** | `20261217T172715Z` | Config archive (`48,668` B) | Public-key `age` encrypted | **Disabled (`REPLICATION_DISABLED_LOCAL_ONLY`)** |

---

## 2. DENTRA-Specific Disaster Recovery Requirements

1. **MySQL Append-Only Triggers (`Error 1419` Prevention):**  
   DENTRA schema migration `2026_12_17_000001_enforce_security_audit_events_append_only_triggers.php` defines `BEFORE UPDATE` and `BEFORE DELETE` triggers on `security_audit_events`. Any clean-host MySQL restore must boot with `--log-bin-trust-function-creators=1` (or privileged `SUPER`/`SYSTEM_USER` session) before streaming decrypted `.sql.gz.age` dumps.
2. **Table-Level Privilege Re-Application:**  
   Standard `mysqldump` SQL dumps of `dentra_prod` do **not** export `mysql.tables_priv` grants (`SELECT, INSERT, REFERENCES, INDEX, TRIGGER` restriction on `security_audit_events`). Clean-host restoration runbooks must explicitly re-apply `OP-DEN-03` grants after import.
3. **11 Mandatory Environment Crypto Keys & Storage Paths:**  
   Interactive secret recovery must restore `.env` containing `APP_KEY` plus all email/phone/clinical/patient encryption & blind-index keys (`docker-compose.production.yml:18-28`), and preserve `storage/app/clinical_attachments` (`0750`/`0640`, `33:33` `www-data`).
4. **Pre-Cutover Mandatory Gate:**  
   Before production WS1-023 deployment or clinical data cutover, WS2 must execute a fresh pre-deploy encrypted snapshot of `dentra_prod`, storage, and `.env` configuration.

---

## 3. Gate D Verdict

- **Gate D (`Verified Clean-Host Restoration of Live Archives`):** **`BLOCKED`** — Clean-host procedural runbook (`Xoftware_X/ops/backup-monitoring/run-offvps-restore-drill.sh` + `WS2-075-DISASTER-RECOVERY-PREPARATION.md`) is documented and local backup automation exists, but actual decryption and clean-host restoration of live `WS2-074` / `WS1-022` `.age` archives requires owner-unlocked offline escrow key execution and remains unverified.
- **Off-Host R2 Replication:** Remains intentionally disabled (`OFFHOST_REPLICATION_ENABLED="false"`) until authorized by the owner.
