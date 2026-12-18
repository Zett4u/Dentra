# WS1-023 (2) — ClamAV Privilege Hardening & Runtime Containment

**Target Digest:** `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8`  
**Isolated Test Container:** `ws1-023-clamav-test`

---

## 1. Security Hardening Applied in Compose

Both `docker-compose.production.yml` (`dentra_prod_clamav`) and `docker-compose.dokploy.yml` (`dentra_staging_clamav`) enforce:

- `cap_drop: ["ALL"]`
- `cap_add: ["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETGID", "SETUID"]` (minimum capability set required by `/init` to create/chown `/run/clamav` and `/var/lib/clamav` and drop to unprivileged user `clamav`)
- `security_opt: ["no-new-privileges:true"]`
- `expose: ["3310"]` with zero `ports:` host bindings (internal backend network only)
- `mem_limit: 2500M` (`2.441GiB` ceiling to eliminate OOM-kill risk during virus signature reload)

---

## 2. Empirical Runtime Verification Results (`ws1-023-clamav-test`)

| Check | Measured Output | Status |
| :--- | :--- | :--- |
| **Healthcheck Readiness** | `healthy` in ~`45s` via `/usr/local/bin/clamdcheck.sh` (`Clamd is up`) | **PASS** |
| **Runtime UID / GID** | `clamd` & `freshclam` running as `Uid: 100`, `Gid: 101` (`clamav:clamav`) | **PASS** |
| **Effective Capabilities** | `CapInh=0000000000000000`, `CapPrm=0000000000000000`, `CapEff=0000000000000000`, `CapBnd=00000000000000cb` | **PASS** |
| **`NoNewPrivs` Flag** | `NoNewPrivs=1` | **PASS** |
| **Port Isolation** | `Ports=map[3310/tcp:[] 7357/tcp:[]]` (`0` host-published ports) | **PASS** |
| **Memory & OOM Headroom** | `1.112GiB / 2.441GiB` (`45.56%`), `OOM=false` | **PASS** |
| **Daemon Socket Probe** | `PING_RESP=PONG` | **PASS** |
| **EICAR Signature Response** | `EICAR_RESP=stream: Eicar-Test-Signature FOUND` | **PASS** |

---

## 3. Additional Automated Test Coverage Added

`tests/Feature/Security/ProductionComposeEncryptionKeysTest.php` was extended to assert that `docker-compose.production.yml` defines the pinned `sha256:6499b2b6...` ClamAV digest, `cap_drop: [ALL]`, the 5 justified `cap_add` entries, `no-new-privileges:true`, internal-only `expose` (no `ports:`), and >= `2048M` memory allocation.
