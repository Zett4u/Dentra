# DENTRA V2 — Phase 8.1 Gate 3B: Encrypted Staging Backup Creation & Verification Report

**Status:** **PASS (All Backup, Encryption, Checksum & Decryption Integrity Checks Verified)**  
**Environment:** STAGING ONLY (`srv2107308`, `187.124.139.188`, project `dentra-staging-cr3whh`)

---

## 1. Encryption & Key Management
- **Tool:** `age` (`1.1.1-1ubuntu0.24.04.3` on server; official `age` binary in `~/.local/bin/` on local WSL)
- **Public Recipient Key:** `age1rgdsvgkfq5sa6wvrmsxgqht2z4c42tmv2z22xdmqnr0khnuxefqshv50dv`
- **Private Key Location:** `~/.config/age/keys.txt` on local WSL workstation (`chmod 600`; **never** transferred to the server and **never** printed).
- **Operator Recovery Requirement:** Keep a secure offline backup of `~/.config/age/keys.txt` — without this private key, the `.age` backups cannot be decrypted.

---

## 2. Backup Artifacts & Verification Summary

| Artifact | Source | Timestamp (UTC) | Size | SHA-256 (Server & Local Match) | Decryption & Format Integrity |
|---|---|---|---|---|---|
| `dentra_staging_pre_p72_20261125_231650Z.sql.gz.age` | `dentra_staging_mysql` / DB `dentra_staging` (`--no-tablespaces --single-transaction --routines --triggers --events --set-gtid-purged=OFF`) | `2026-11-25 23:16:50Z` | `152K` | `c2ce9b92abad14ec2148fb5b43aeae2c56ab2eca452323f2edc90ed13e604d8f` | `age -d` + `gzip -t` **PASS** (`SQL_BYTES=1942531`) |
| `dentra_staging_app_storage_pre_p72_20261125_231610Z.tar.gz.age` | Docker volume `dentra-staging-cr3whh_app_storage` (`:ro` Alpine mount) | `2026-11-25 23:16:10Z` | `2.2M` | `c2cd9557a43b6353afa4812bb585459843129d14cc71104359c86db84971b91e` | `age -d` + `tar -tzf -` **PASS** (`TAR_ENTRIES=60`) |

- **Server Paths:**
  - `/root/backups/dentra_staging_pre_p72_20261125_231650Z.sql.gz.age`
  - `/root/backups/dentra_staging_app_storage_pre_p72_20261125_231610Z.tar.gz.age`
  - `/root/backups/dentra_staging_pre_p72_20261125_231650Z.sha256`
- **Local Independent Copy (`~/dentra-staging-backups/`):**
  - Both `.age` archives and `.sha256` transferred via `scp` and verified with matching SHA-256 checksums.

---

## 3. Recovery Procedure (Reference Only — Not Executed)
1. **Database Restore (if ever required):**
   ```bash
   age -d -i ~/.config/age/keys.txt ~/dentra-staging-backups/dentra_staging_pre_p72_20261125_231650Z.sql.gz.age \
     | gzip -dc \
     | ssh root@187.124.139.188 'docker exec -i dentra_staging_mysql sh -c "exec mysql -u\"\$MYSQL_USER\" -p\"\$MYSQL_PASSWORD\" \"\$MYSQL_DATABASE\""'
   ```
2. **Application Storage Restore (if ever required):**
   ```bash
   age -d -i ~/.config/age/keys.txt ~/dentra-staging-backups/dentra_staging_app_storage_pre_p72_20261125_231610Z.tar.gz.age \
     | ssh root@187.124.139.188 'docker run --rm -i -v dentra-staging-cr3whh_app_storage:/target alpine:latest tar -xzf - -C /target'
   ```

---

## 4. Boundary Confirmation
- Zero plaintext SQL backups persisted; zero containers restarted; zero commits, pushes, promotions, or deployments executed.
- **Ready for separate operator authorization for Gate 4–7 (Release Commit, `staging` Promotion, Dokploy Deployment & Post-Deploy Acceptance).**
