# WS1-021 — CR-2026-12-17-03 Security Hardening & ClamAV Remediation Report

**Change Request Closed (Code + Tests):** `CR-2026-12-17-03`  
**Workstream:** `WS1` (DENTRA V2 Clinical Satellite)  
**Branch:** `feat/ws1-021-dentra-production-readiness` (`/home/zendrick/projects/Clinic-ws1-021`)

---

## 1. Control `WS3-F-DEN-ATT-01` — Clinical Attachment Quarantine, Magic-Byte Validation & ClamAV Malware Scanning

### Implementation Summary
- **Schema (`database/migrations/2026_12_17_000002_add_malware_scan_columns_to_visit_attachments_table.php`):** Added `sha256` (indexed `string(64)`), `scan_status` (`pending` default, `clean`, `infected`, `scan_error`, indexed), `scanned_at`, `scan_engine`, and `scan_error_reason` to `visit_attachments` with reversible `down()`.
- **Model (`app/Models/VisitAttachment.php`):** Added `SCAN_STATUS_*` constants, `$fillable`/`$casts` coverage, and `isScanClean()` enforcing both `scan_status === 'clean'` and non-quarantine path prefix (`! str_starts_with($file_path, 'quarantine/')`).
- **Configuration (`config/security.php` & `.env.example`):** Added `security.clinical_attachments` with `max_bytes` (`10485760`), `quarantine_prefix` (`quarantine`), and `clamav` (`enabled` defaulting `true` in `production`, `fail_closed: true`, `driver: tcp|socket`, `host`, `port: 3310`, `socket`, `timeout: 10.0`).
- **Shared Scanner Service (`app/Domains/Document/Services/ClinicalAttachmentScannerService.php`):**
  1. Validates non-empty payload `<= 10MB`, rejects script/executable signatures (`<?php`, `<?=`, `<script`, `<svg`, `\x7FELF`, `MZ`, `#!`), verifies exact magic bytes (`\xFF\xD8\xFF` JPEG, `\x89PNG\r\n\x1A\n` PNG, `GIF87a`/`GIF89a`, `RIFF....WEBP`, `%PDF-`), verifies filename extension matches magic bytes, and cross-checks via `finfo(FILEINFO_MIME_TYPE)`.
  2. Writes bytes first into private `local` disk quarantine (`quarantine/tenants/{tenantId}/...` with `0640`/`0750` permissions) and logs `clinical_attachment.quarantined`.
  3. Streams payload over ClamAV `zINSTREAM\0` binary protocol (`stream: OK\0` promotes atomically out of quarantine to `tenants/{tenantId}/...`; `FOUND` purges quarantine bytes, logs critical alert + non-PHI `clinical_attachment.scan_infected`, and returns HTTP `422` `CLINICAL_ATTACHMENT_INFECTED`; daemon outage/timeout fails closed in quarantine, logs `clinical_attachment.scan_failed`, persists `scan_error`, and returns HTTP `503` `CLINICAL_ATTACHMENT_SCAN_UNAVAILABLE`). Only non-production (`local`/`testing`) with `CLAMAV_ENABLED=false` permits `magic_byte_only_nonprod` completion.
- **Unified Controller & Storage Enforcement:**
  - `ClinicalAttachmentController::store()` and `show()` (`app/Http/Controllers/Web/ClinicalAttachmentController.php`)
  - `PatientDocumentController::store()` and `show()` (`app/Http/Controllers/Web/PatientDocumentController.php`)
  - `MedicalDocumentStorageService::getDocumentContent()` (`app/Domains/Document/Services/MedicalDocumentStorageService.php`)
  All endpoints call `assertDownloadAllowed()`, failing closed (`HTTP 423 Locked` `CLINICAL_ATTACHMENT_QUARANTINED` or `RuntimeException`) on `pending`, `infected`, `scan_error`, or `quarantine/*` paths while logging `clinical_attachment.download_blocked_quarantined`.
- **Retry / Operational Command (`app/Console/Commands/ClinicalAttachmentsRescanCommand.php`):** Added `php artisan clinical-attachments:rescan` (`--tenant`, `--limit`, `--json`) to re-scan quarantined `pending`/`scan_error` records and promote clean attachments once `clamd` recovers.
- **Production Compose Sidecar (`docker-compose.production.yml`):** Added isolated internal `clamav` (`clamav/clamav:1.4`) on `dentra_prod_backend_net` with `clamdcheck.sh` healthcheck and zero host ports, wired `CLAMAV_*` env defaults into `x-dentra-prod-php-env`.

---

## 2. Control `WS3-F-DEN-AUD-01` — `security_audit_events` Append-Only Integrity

- **Eloquent Model Guard (`app/Models/SecurityAuditEvent.php`):** Registered `static::updating()` and `static::deleting()` hooks throwing `DomainException('AUDIT_IMMUTABLE: security_audit_events records are append-only and cannot be modified or deleted.')`.
- **MySQL / MariaDB Triggers (`database/migrations/2026_12_17_000001_enforce_security_audit_events_append_only_triggers.php`):** Created `BEFORE UPDATE` (`trg_security_audit_events_no_update`) and `BEFORE DELETE` (`trg_security_audit_events_no_delete`) triggers executing `SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AUDIT_IMMUTABLE: ...'`, with clean `down()` trigger drops.
- **Legacy Migration & Test Alignment:** Updated `LegacyMigrationService.php` so idempotent audit-log replay and migration rollback preserve immutable `security_audit_events` rows rather than attempting `UPDATE` or `DELETE` against trigger-protected audit records. Updated `PlatformSuperAdminControlCenterTest`, `DirectLoginAndLogoutTest`, `InvitationConcurrencyTest`, and `Phase7DominguezMigrationRemediationTest` accordingly, plus added `SecurityAuditEventImmutabilityTest`.
- **Retention & DBA Privilege Note:** Application DB roles (`dentra_prod_user`) must NOT hold `SUPER`, `TRIGGER`, or `DROP` privileges on `security_audit_events` in production; off-host syslog/log shipping handles archival beyond local hot retention windows.

---

## 3. Control `WS3-F-DEN-DEP-01` — Container Dependency Audit Remediation

| Stack | Tool & Environment | Baseline Result | Remediation Applied | Final Result |
| :--- | :--- | :--- | :--- | :--- |
| **PHP / Composer** | `composer audit --locked` in `xoftware_x-app` container | `31` advisories across `9` packages (`guzzlehttp/guzzle 7.18.0`, `laravel/octane v2.20.0`, `symfony/* v7.4.26/v7.4.24`) | Targeted lockfile update (`guzzlehttp/guzzle 7.18.0=>7.19.1`, `guzzlehttp/psr7 2.13.7=>2.13.8`, `laravel/octane v2.20.0=>v2.28.0`, `symfony/{console,error-handler,http-foundation,http-kernel,mailer,mime,routing,string,translation} v7.4.26=>v7.4.27`, `symfony/psr-http-message-bridge v7.4.24=>v7.4.27`, `laminas/laminas-diactoros 3.10.1=>3.10.2`; `0` major bumps) | **`No security vulnerability advisories found.`** (exit `0`) |
| **Frontend / npm** | `npm audit --omit=dev` in `node:22-alpine` container | `found 0 vulnerabilities` | Clean baseline retained | **`found 0 vulnerabilities`** (exit `0`) |
