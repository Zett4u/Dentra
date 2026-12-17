# WS1-022 — OP-DEN-01 Legacy Attachment Scan & Quarantine Closure

- **Change Request Reference:** `CR-2026-12-17-04` (`OP-DEN-01`)
- **Commit:** `be0a6e237fc0857b8f792d59a9972cfa0b66db04`

## 1. Root Cause Fixed
`app/Domains/Migration/Services/LegacyMigrationService.php` previously stamped imported legacy attachments with `'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN` and `'scan_engine' => 'legacy_migration_verified'` without routing bytes through `ClinicalAttachmentScannerService` / ClamAV.

## 2. Production & Code State
- **Production `dentra_prod.visit_attachments` inspection:** `0` existing rows before and after deployment; `0` pending or unscanned files on `dentra-prod-nqjgdl_dentra_prod_app_storage`.
- **Scanner Enhancement (`app/Domains/Document/Services/ClinicalAttachmentScannerService.php`):**
  - Added `bool $enforceExtensionMatch = true` parameter to `quarantineValidateAndScanUpload()`, `quarantineValidateAndScanBytes()`, and `detectAndVerifyMagicType()`.
  - Preserved strict magic-byte validation, executable/PHP/HTML/SVG script blocking, MIME normalization, private quarantine staging, and fail-closed `scan_error` retention even when `enforceExtensionMatch: false` accommodates historical filename extension quirks.
- **Migration Enforcement (`app/Domains/Migration/Services/LegacyMigrationService.php`):**
  - Replaced blind `CLEAN` / `'legacy_migration_verified'` assignment with `ClinicalAttachmentScannerService::quarantineValidateAndScanBytes(..., enforceExtensionMatch: false)`.
  - Infected payloads immediately abort with `RuntimeException`.
  - When ClamAV fails closed (`scan_status = 'scan_error'`), bytes remain in `quarantine/` with `scan_status='scan_error'` and `scan_error_reason` recorded; only verified `'clean'` scans promote to final private tenant storage.

## 3. Verification Performed
- `ClinicalAttachmentMalwareScanTest::test_op_den_01_legacy_migration_scan_requires_clamav_when_enabled_and_fails_closed` passed (`stream: OK` promotes & normalizes MIME; dead ClamAV port retains file in `quarantine/` as `scan_error`).
- Targeted suite across `ClinicalAttachmentMalwareScanTest`, `Slice7LegacySqlMigrationParityTest`, `Phase7DominguezMigrationRemediationTest`, `DominguezPreMigrationPreparationTest`, `SecurityAuditEventImmutabilityTest`, and `ProductionComposeEncryptionKeysTest`: **21 tests, 445 assertions OK**.
- Live production `php artisan clinical-attachments:rescan --json`: `{"processed": 0, "clean": 0, "infected": 0, "scan_error": 0}`.
- **Cutover Gate Note:** Staging `Tenant #27` remained untouched per WS1-022 boundaries; executing `clinical-attachments:rescan` on staging against a healthy live `clamd` remains a mandatory pre-cutover step before exporting `Tenant #27`.
