# WS1-022 — Image Provenance, Trivy Vulnerability Scans & Deployment

## 1. Immutable Production Images Built from Git Archive (`be0a6e237fc0857b8f792d59a9972cfa0b66db04`)
Clean source exported via `git archive` (no working-tree drift or dev artifacts) and built with `--no-cache`:

- **`dentra-app:be0a6e237fc0857b8f792d59a9972cfa0b66db04`**
  - Image ID / Digest: `sha256:195cfc1da7c492b1f1071e1f0662f9f6ce9b6eaa7e19e01f54b69437f244eb6d`
  - Verified embedded `.built_rev`: `be0a6e237fc0857b8f792d59a9972cfa0b66db04`
- **`dentra-sse:be0a6e237fc0857b8f792d59a9972cfa0b66db04`**
  - Image ID / Digest: `sha256:d1dc5258283c2e3dafa2320394d55db4ab19113ebde0eb6ce02a5bfccfdc54d9`
- **`clamav/clamav@sha256:cbc30de94b6e9b33ac14136ff45306cee02a1f9ae522394a3cc5b9215d1affe9`** (`clamav/clamav:1.4`, image ID `cbc30de94b6e`)

## 2. Trivy Scan Results (`--severity CRITICAL,HIGH --ignore-unfixed`)
- `dentra-app:be0a6e237fc0857b8f792d59a9972cfa0b66db04` (`alpine 3.25.1` + `composer-vendor`): **0 CRITICAL, 0 HIGH**
- `dentra-sse:be0a6e237fc0857b8f792d59a9972cfa0b66db04` (`alpine 3.25.1` + `node-pkg`): **0 CRITICAL, 0 HIGH**
- `clamav/clamav@sha256:cbc30de94b6e9b33ac14136ff45306cee02a1f9ae522394a3cc5b9215d1affe9` (`alpine 3.24.4`): **0 CRITICAL, 17 HIGH** (`busybox`, `busybox-binsh`, `ssl_client`, `libcrypto3`, `libssl3`, `libxml2` fixed in newer Alpine patch packages; mitigated via internal-only backend Docker network with zero ingress/ports).

## 3. Dokploy Compose Preservation & Rollout Sequence
- Preserved live Dokploy `web` Traefik labels (`dentra-prod-nqjgdl-4-web{,secure}` + `dentra-prod-web`), `default` network, Redis `--rename-command` hardening (`FLUSHALL`, `FLUSHDB`, `DEBUG`, `MODULE`, `CONFIG` disabled), and Nginx `server_tokens off;` + `Strict-Transport-Security`.
- Updated `/etc/dokploy/compose/dentra-prod-nqjgdl/code/.env` (`0600` permissions) and `docker-compose.candidate.yml` (`pull_policy: never`).
- Promoted `clamav` first until `Clamd is up`, then recreated `app`, `sse`, `worker`, `notification_worker`, `scheduler`, and `web` (`--no-deps`), leaving `mysql` and `redis` uninterrupted.
- Applied migrations `2026_12_17_000001_enforce_security_audit_events_append_only_triggers` and `2026_12_17_000002_add_malware_scan_columns_to_visit_attachments_table` (`101` total migrations), rebuilt Laravel caches (`config:cache`, `route:cache`, `event:cache`), restarted queue workers cleanly, enforced `OP-DEN-03` grants, and removed temporary `/opt/dentra-build-ws1-022`.
