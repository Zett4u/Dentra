# Attachment Exception Report

**Approved Policy:** `MISSING ATTACHMENTS: FLAG` (preserve manifest exceptions cleanly as missing files without fabricating replacements, while keeping migration unblocked and verifying intact Sep 17 file integrity).

## 1. Source Attachment Audit (`dominguez-dental` — Zero PHI)

| `attachment_id` | `visit_id` | Original File Metadata | Expected Path | Size (Bytes) | Uploaded At | Status & SHA-256 |
|---:|---:|---|---|---:|---|---|
| `1` | `5` | `other`, `image` | `private/visit_attachments/5/other_6a8fbee723a65_5.jpg` | `66,280` | `2026-08-27 12:36:55` | **`missing_source_file`** (flagged `ATTACHMENT_FILE_MISSING_ON_DISK`) |
| `2` | `8` | `xray`, `image` | `private/visit_attachments/8/xray_6a8fc431e9b69_8.jpg` | `66,280` | `2026-08-27 12:59:29` | **`missing_source_file`** (flagged `ATTACHMENT_FILE_MISSING_ON_DISK`) |
| `6` | `40` | `other`, `image` | `private/visit_attachments/40/other_6aab6c8ddd781_40.jpg` | `159,305` | `2026-09-17 12:29:01` | **PRESENT & VERIFIED** (`sha256: 8ac06d7ad104e03ce2983f32056ac06676ccd9a59f58dd099b1431c0af0bac61`) |

## 2. Forensic Search Summary
- Checked container `/var/www/html/private`, `/opt/dominguez-dental`, and `/var/lib/docker/volumes`.
- Attachments `#1` and `#2` predate the `2026-09-17` / `2026-09-26` volume initialization by 3 weeks and are unrecoverable from current VPS volumes.
- Disk volume `dominguez_visit_attachments` also holds `13` orphaned image files (`0, 451, 482, 497, 502, 1255, 1257, 1259`) with no matching `visit_attachments` DB records; those unreferenced files are ignored cleanly.

## 3. Private Storage Permission Remediation Verification
- Phase 7 `LegacyMigrationService::ensurePrivateStoragePermissions()` enforces `0750` on tenant/encounter directories and `0640` on copied attachment files (`www-data:www-data`, zero world access `0007 === 0`), resolving the Phase 6 `root:root 0700` web-worker `404` blocker.

**Result:** **PASS (2 missing August source files documented & flagged; Sep 17 file intact & permission defect fixed)**
