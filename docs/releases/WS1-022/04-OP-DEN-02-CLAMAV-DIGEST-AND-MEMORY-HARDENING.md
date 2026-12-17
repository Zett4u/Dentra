# WS1-022 — OP-DEN-02 ClamAV Digest Pinning & Memory Provisioning

- **Change Request Reference:** `CR-2026-12-17-04` (`OP-DEN-02`)
- **Files Updated:**
  - `/home/zendrick/projects/Clinic-ws1-021/docker-compose.production.yml` (`be0a6e237fc0857b8f792d59a9972cfa0b66db04`)
  - `/home/zendrick/projects/Clinic-ws1-021/tests/Unit/Deployment/ProductionComposeEncryptionKeysTest.php`
  - Live `/etc/dokploy/compose/dentra-prod-nqjgdl/code/docker-compose.production.yml` & `docker-compose.candidate.yml`

## 1. Changes Applied
- Replaced floating `clamav/clamav:1.4` image tag with immutable digest pin:
  `clamav/clamav@sha256:cbc30de94b6e9b33ac14136ff45306cee02a1f9ae522394a3cc5b9215d1affe9` (verified matching `xwx_prod_clamav` on VPS).
- Raised `dentra_prod_clamav` memory limit from `1536M` to `2500M` (providing headroom above ~1GiB idle RSS and concurrent `freshclam` signature reloads).
- Maintained internal-only attachment to `dentra_prod_backend_net` with zero published host ports and `/usr/local/bin/clamdcheck.sh` healthcheck.

## 2. Live Verification
- `docker compose config --quiet` passed (`LIVE_COMPOSE_VALID_OK`).
- `dentra_prod_clamav` started first, passed `/usr/local/bin/clamdcheck.sh` (`Clamd is up`), and reached `(healthy)` with `Restarts=0`, `OOMKilled=false`.
- Post-deployment `docker stats --no-stream`: `dentra_prod_clamav` RSS `951.8MiB / 2.441GiB (38.07%)`.
- Note on upstream base OS CVEs: Trivy (`--severity CRITICAL,HIGH --ignore-unfixed`) reported `0` CRITICAL and `17` HIGH OS package advisories (`busybox`, `openssl`, `libxml2` in `alpine 3.24.4`) in the upstream `clamav/clamav` digest, mitigated by private internal network isolation (no ingress or shell exposure).
