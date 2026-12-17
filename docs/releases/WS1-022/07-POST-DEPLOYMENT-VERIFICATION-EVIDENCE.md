# WS1-022 — Post-Deployment Live Verification Evidence

All checks were performed post-promotion against live `clinic.xoftwarex.com` / `dentra_prod_*` using synthetic/non-mutating checks with **0** real patient, tenant, attachment, or audit records created or modified.

## 1. Public HTTP, TLS Headers & Vite Assets
- `GET https://clinic.xoftwarex.com/up` -> `HTTP/2 200` (`server: nginx` with no version number, `strict-transport-security: max-age=31536000; includeSubDomains`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, strict CSP)
- `GET https://clinic.xoftwarex.com/health` -> `HTTP/2 200`, `{"status":"ok","service":"dentra-clinic-v2","checks":{"database":"ok","migrations":"ok","cache_queue":"ok","mail_delivery":"ready"}}`
- `GET https://clinic.xoftwarex.com/login` -> `HTTP/2 200`, issued encrypted `dentra_prod_session` cookie (342 bytes) and `XSRF-TOKEN`; all Vite bundle URLs (`/build/assets/app-BSZmqTn-.js`, `app-D1wq1PZb.css`, `app-DY0K_CGE.js`, `vendor-ui-DVDhmjNH.js`) returned `HTTP 200`.

## 2. Runtime Config, DB, Redis & Co-Resident Platform Reachability
- `config('app.env') === 'production'`, `config('app.debug') === false`, `config('session.encrypt') === true`
- `config('services.xoftware_x.enabled') === false` (`XOFTWARE_INTEGRATION_ENABLED=false`)
- `config('services.xoftware_x.billing_self_service_enabled') === false` (`BILLING_SELF_SERVICE_ENABLED=false`)
- `MAYA_VAULT_ENABLED=false`, `OFFHOST_REPLICATION_ENABLED="false"`
- `DB::selectOne('SELECT 1')` -> `1`; `Redis::ping()` -> `1`; `Redis FLUSHALL` -> `ERR unknown command 'FLUSHALL'`
- From inside `dentra_prod_app`: `https://xoftwarex.com/.well-known/openid-configuration` -> `200` (`issuer=https://xoftwarex.com`), `jwks.json` -> `200` (`keys=2`).
- Co-resident `https://xoftwarex.com/api/v1/health` -> `HTTP 200` (`operational`), all `8` `xwx_prod_*` containers `(healthy)`.

## 3. Live `dentra_prod_clamav` (`zINSTREAM`) Verification
Verified inside `dentra_prod_app` via `ClinicalAttachmentScannerService`:
- Clean 1×1 PNG -> `status=clean`, `engine=clamav`
- EICAR test string -> `status=infected`, `engine=clamav`, `sig=Eicar-Test-Signature`
- Polyglot `<?php echo 1;` spoofed as `shell.jpg` -> rejected via `ValidationException`
- Simulated dead ClamAV port (`33999`) -> `status=scan_error` (`CLAMAV_UNAVAILABLE: Connection refused (111)`)
- `php artisan clinical-attachments:rescan --json` -> `{"processed": 0, "clean": 0, "infected": 0, "scan_error": 0}`

## 4. Container Health, Memory, Logs & DB Invariants
- All `9` `dentra_prod_*` containers healthy (`web`, `app`, `sse`, `worker`, `notification_worker`, `scheduler`, `clamav`, `mysql`, `redis`); `worker` & `notification_worker` each have `Restarts=1` from intentional post-`config:cache` `php artisan queue:restart`, others `0`, `OOMKilled=false` on all `9`.
- `dentra_prod_clamav` RSS: `951.8MiB / 2.441GiB` (`38.07%`).
- `dentra_prod` counts: `tenants=0`, `users=0`, `patients=0`, `visit_attachments=0`, `security_audit_events=4`, `failed_jobs=0`, `migrations=101`.
- Scheduler actively processing `clinic:process-deliveries` & `realtime:relay-outbox` (`1s DONE`); `[dentra-sse] Async SSE Gateway listening on :8080`.
- Today's log contained only the intentional CLI argument test trace before passing named-argument runs; zero runtime HTTP/worker errors after promotion.
