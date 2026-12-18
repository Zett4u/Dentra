# WS1-023 (1) — ClamAV Image Parity & CVE Remediation

**Feature Branch:** `feat/ws1-023-dentra-security-parity`  
**Worktree:** `/home/zendrick/projects/Clinic-ws1-023`  
**Authority:** `CR-2026-12-17-05` (`WS2-075` Shared Production Security Remediation) & `WS3-004` (`RSK-06`)

---

## 1. Objective

Eliminate the **17 HIGH Trivy CVEs** (`7` `libxml2 2.13.9-r2`, `4` `libcrypto3`/`libssl3 3.5.9-r0`, `6` `busybox`/`busybox-binsh`/`ssl_client 1.37.0-r31`) identified in the legacy `dentra_prod_clamav` image (`sha256:cbc30de94b6e9b33ac14136ff45306cee02a1f9ae522394a3cc5b9215d1affe9`) by aligning both DENTRA production and staging Compose definitions to the `WS2-075` verified upstream image digest.

---

## 2. Digest Parity Comparison

| Field | Previous DENTRA (`WS1-022` / Staging) | Target `WS1-023` (`WS2-075` Parity) |
| :--- | :--- | :--- |
| **Pinned Digest** | `clamav/clamav@sha256:cbc30de94b6e9b33ac14136ff45306cee02a1f9ae522394a3cc5b9215d1affe9` (prod) / unpinned `:stable` (staging) | `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8` (`amd64` manifest matching `Xoftware_X`) |
| **Engine / Signature DB** | `ClamAV 1.4.6` / Alpine `3.24.4` | `ClamAV 1.4.7/28210/Sun Dec 13 06:26:32 2026` / Alpine `3.25.0` |
| **Trivy (`--ignore-unfixed`) CRITICAL** | `0` | **`0`** |
| **Trivy (`--ignore-unfixed`) HIGH** | **`17`** (`libxml2`, `openssl`, `busybox`) | **`0`** |
| **Trivy (`--ignore-unfixed`) MEDIUM / LOW** | Not remediated | `9` MEDIUM / `6` LOW (`busybox`/`ssl_client` `1.38.0-r9`, `libcurl` `8.23.0-r0`) |
| **Compose Targets Updated** | N/A | `docker-compose.production.yml` (`dentra_prod_clamav`, lines 468–496) & `docker-compose.dokploy.yml` (`dentra_staging_clamav`) |

---

## 3. Compose & Configuration Validation

1. **Docker Compose Config Check:**  
   `docker compose -f docker-compose.production.yml config --quiet` and `docker compose -f docker-compose.dokploy.yml config --quiet` returned **`BOTH_COMPOSE_VALID_OK`** (exit `0`).
2. **Staging Environment Parity:**  
   Added `CLAMAV_ENABLED`, `CLAMAV_HOST`, `CLAMAV_PORT`, `CLAMAV_TIMEOUT_SECONDS`, `CLAMAV_FAIL_CLOSED`, and `dentra_staging_clamav` health/network configuration into `docker-compose.dokploy.yml` to remove legacy drift between staging and production attachment scanning.
3. **Production Change Freeze Preserved:**  
   Live `dentra_prod_clamav` (`sha256:cbc30de9...`) on `srv2107308` was **not** modified or recreated; this change prepares the immutable release artifact for WS2-coordinated cutover after `WS3-005` acceptance.
