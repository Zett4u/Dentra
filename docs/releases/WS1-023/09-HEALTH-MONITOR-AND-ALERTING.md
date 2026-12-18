# WS1-023 (9) — Shared Health Monitor & Alerting Parity Verification

**Authoritative Script Verified (Read-Only):** `/home/zendrick/projects/Xoftware_X/ops/backup-monitoring/check-prod-health.sh` (`@ bf9b82d`)  
**Scope Boundary:** Executed static syntax, unit tests, and an isolated 13-scenario stubbed Docker/HTTP harness locally. Live VPS `/usr/local/sbin/check-prod-health.sh` was **not** overwritten or modified.

---

## 1. Script Coverage & DENTRA Parity Verification

`Xoftware_X/ops/backup-monitoring/check-prod-health.sh` extends legacy 17-container monitoring to **19 containers** (9 DENTRA including `dentra_prod_clamav`, 8 Xoftware X including `xwx_prod_sse`, 2 Legacy FlexZone), validating:
- Running state, Docker healthcheck status, and `OOMKilled` state for every container.
- Active `/usr/local/bin/clamdcheck.sh` PING probes on both `xwx_prod_clamav` and `dentra_prod_clamav`.
- Active `/healthz` probes on both `xwx_prod_sse` and `dentra_prod_sse`.
- External HTTPS health endpoints (`https://clinic.xoftwarex.com/up`, `https://xoftwarex.com/api/v1/health`) and TLS certificate expiration threshold (`TLS_MIN_DAYS`, default `14`).
- Retry-safe JSON `ALERT_WEBHOOK_URL` dispatch (`Authorization: Bearer`, `X-Prod-Health-Signature` HMAC-SHA256) + cooldown deduplication (`SUPPRESSED_COOLDOWN`) + recovery alerting (`HEALTH_MONITOR_RECOVERED`) with strict secret redaction.

---

## 2. Verification Results (`13/13` Isolated Scenarios PASS)

| Check | Command / Scenario | Observed Result |
| :--- | :--- | :---: |
| **Shell Syntax** | `bash -n ops/backup-monitoring/check-prod-health.sh` | Exit `0` (**PASS**) |
| **WS2 Unit Suite** | `python3 -m unittest test_check_prod_health.py` | `Ran 2 tests in 2.837s - OK` (**PASS**) |
| **Scenario 1 (`1_healthy`)** | All 19 containers healthy + ClamAV/SSE/HTTPS/TLS OK | **PASS** |
| **Scenario 2 (`2_clamav_unhealthy`)** | `dentra_prod_clamav` unhealthy / failing `clamdcheck.sh` | **PASS** (alert triggered) |
| **Scenario 3 (`3_sse_unhealthy`)** | SSE `/healthz` failure | **PASS** (alert triggered) |
| **Scenario 4 (`4_container_missing`)** | Missing container in Docker inspect | **PASS** (alert triggered) |
| **Scenario 5 (`5_container_restarting`)** | Container in `restarting` loop | **PASS** (alert triggered) |
| **Scenario 6 (`6_oom_killed`)** | `OOMKilled=true` flag set | **PASS** (alert triggered) |
| **Scenario 7 (`7_tls_expiring`)** | Certificate remaining days < threshold | **PASS** (alert triggered) |
| **Scenario 8 (`8_webhook_timeout`)** | Timed-out alert webhook endpoint handled cleanly with bounded retries | **PASS** |
| **Scenario 9 (`9_webhook_auth_fail`)** | HTTP 401/403 webhook rejection logged safely without crashing state machine | **PASS** |
| **Scenario 10 (`10_dedup_suppressed`)** | Repeated failure within cooldown window logged `SUPPRESSED_COOLDOWN` | **PASS** |
| **Scenario 11 (`11_recovery`)** | Restoration of healthy state emits `HEALTH_MONITOR_RECOVERED` | **PASS** |
| **Scenario 12 (`12_missing_alert_cfg`)** | Graceful degradation when `alerts.env` is absent | **PASS** |
| **Scenario 13 (`13_secret_redaction`)** | Bearer token, webhook URL, and HMAC secrets absent from logs/status/state files | **PASS** |

*(Deployment Note: Installing `ops/backup-monitoring/check-prod-health.sh` onto `/usr/local/sbin/check-prod-health.sh` on `srv2107308` remains a WS2 deployment step authorized together with `WS2-075` + `WS1-023` promotion.)*
