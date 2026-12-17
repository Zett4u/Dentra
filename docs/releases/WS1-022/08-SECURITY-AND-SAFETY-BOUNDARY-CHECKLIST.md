# WS1-022 — Security & Hard Change-Boundary Checklist

| Boundary / Safety Requirement | Live Observed State | Verdict |
|---|---|---|
| Staging `Tenant #27` untouched | Zero staging writes/exports executed | PASS |
| Production tenants/patients/users empty | `tenants=0`, `users=0`, `patients=0`, `visit_attachments=0` | PASS |
| `XOFTWARE_INTEGRATION_ENABLED=false` | `config('services.xoftware_x.enabled') === false` | PASS |
| `BILLING_SELF_SERVICE_ENABLED=false` | `config('services.xoftware_x.billing_self_service_enabled') === false` | PASS |
| `MAYA_VAULT_ENABLED=false` | Verified in `dentra_prod_app` env | PASS |
| `SESSION_ENCRYPT=true` | `config('session.encrypt') === true`, encrypted 342B session cookie | PASS |
| `CLAMAV_ENABLED=true` & `CLAMAV_FAIL_CLOSED=true` | Live TCP scan + fail-closed `scan_error` verified | PASS |
| `OP-DEN-01` Legacy migration scanner enforced | Enforced in code & verified by PHPUnit; staging rescan noted as pre-cutover gate | PASS (prod/code); pre-cutover gate preserved |
| `OP-DEN-02` ClamAV `2500M` & `@sha256` digest pin | Active in Compose & live container (`38.07%` of `2.44GiB`) | PASS |
| `OP-DEN-03` Append-only `security_audit_events` | `dentra_prod_user` `ERROR 1142`; `root` triggers `ERROR 1644`; Eloquent `DomainException` | PASS |
| `OFFHOST_REPLICATION_ENABLED=false` | Preserved in `/etc/prod-backups/offhost.env` | PASS |
| Co-resident `xwx_prod_*` undisturbed | `https://xoftwarex.com/api/v1/health` HTTP `200`, `8/8` healthy | PASS |
| Secrets redacted everywhere | Zero secret values printed in logs, docs, or git | PASS |
