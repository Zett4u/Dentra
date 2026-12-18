# WS1-023 (3) — ClamAV Functional Regression & Attachment Matrix

**Engine Under Test:** Hardened `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8` (`ClamAV 1.4.7/28210`)  
**Scanner Service Under Test:** `App\Domains\Document\Services\ClinicalAttachmentScannerService`  
**Automated Suite:** `tests/Feature/Security/ClinicalAttachmentMalwareScanTest.php` (`8` tests, `144` assertions — **PASS**)

---

## 1. Live Hardened ClamAV + Laravel Integration Probes (`task-57489`, exit `0`)

Executed inside an isolated container running `ClinicalAttachmentScannerService::scanBytesWithClamAv()` directly against `ws1-023-clamav-test`:

| Probe Case | Expected Verdict | Observed Output |
| :--- | :--- | :--- |
| Clean PNG bytes | `clean` | `CLEAN_PNG=clean` |
| Clean JPEG bytes | `clean` | `CLEAN_JPEG=clean` |
| Clean PDF bytes | `clean` | `CLEAN_PDF=clean` |
| Malformed PDF bytes | `clean` (no daemon crash) | `MALFORMED_PDF=clean` |
| Zero-byte payload | `clean` | `ZERO_BYTE=clean` |
| EICAR standard test signature | `infected` | `EICAR=infected (Eicar-Test-Signature)` |
| Stopped `clamd` daemon (`CLAMAV_FAIL_CLOSED=true`) | `scan_error` | `OUTAGE=scan_error (CLAMAV_UNAVAILABLE)` |
| Post-outage daemon restart recovery | `healthy` + `clean` | `POST_RESTART_SCAN=clean` |

---

## 2. Code Defect Discovered & Fixed During Matrix Testing

- **Finding:** `ClinicalAttachmentScannerService::quarantineValidateAndScanUpload()` (`L85`) accepted `$enforceExtensionMatch` in its method signature but failed to forward `enforceExtensionMatch: $enforceExtensionMatch` when calling internal MIME/extension validation.
- **Fix:** Explicitly forwarded `enforceExtensionMatch: $enforceExtensionMatch` so strict MIME-to-extension checking cannot be silently bypassed by upload callers.
- **Verification:** Covered in `ClinicalAttachmentMalwareScanTest.php` alongside Laravel Pint formatting pass (`OK (8 tests, 144 assertions)`).

---

## 3. 20-Case Security & Fail-Closed Regression Matrix Summary

The PHPUnit suite (`ClinicalAttachmentMalwareScanTest.php`, **PASS**) exercises:
1. Clean clinical upload quarantine -> scan -> clean promotion -> `0750`/`0640` permissions (`enforcePrivateFilePermissions()`).
2. Clean authenticated attachment & document downloads (`200 OK`) + clean patient document flow.
3. EICAR / infected upload rejection (`422 CLINCIAL_ATTACHMENT_INFECTED` / `Eicar-Test-Signature`), quarantine isolation, and non-downloadability.
4. Spoofed MIME/extension mismatch rejection, oversized payload block, SVG XSS payload rejection, and disallowed executable file extension rejection.
5. `pending`, `quarantined`, `infected`, and `scan_error` downloads blocked (`423 Locked`).
6. Fail-closed outage behavior (`503 CLAMAV_UNAVAILABLE`) when `CLAMAV_ENABLED=true` & `CLAMAV_FAIL_CLOSED=true` and `clamd` is unreachable.
7. Cross-tenant clinical attachment download isolation (`404`).
8. Security audit logging of infected upload rejections and fail-closed blocks without leaking PHI.
