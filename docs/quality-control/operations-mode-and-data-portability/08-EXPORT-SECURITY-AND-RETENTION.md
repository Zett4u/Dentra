# 08 — Export Security, Encryption and Retention

**Domain:** Cryptographic Protection, Audit Integrity & Retention Pruning  
**Scope:** AES-256-GCM Envelope Security, SHA-256 Integrity & Scheduled Pruning  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Threat Model & Safeguards

Export archives aggregate high-value Protected Health Information (PHI) and financial transaction logs. To prevent data leakage or file tampering, DENTRA V2 implements defense-in-depth security:

| Threat | Security Control | Implementation |
| :--- | :--- | :--- |
| **Disk/Storage Theft** | AES-256-GCM Encryption at Rest | Stored files on `local` disk are authenticated encrypted envelopes (`CLINICAL_ENC_KEY_V1`) |
| **Tampering / Bit Rot** | Cryptographic Hash Verification | SHA-256 checksum calculated on creation and validated before any download stream |
| **Predictable URLs** | Signed Route & Tenant Check | Download routes validate tenant ownership and user standing; direct disk paths are non-public |
| **Stale PHI on Disk** | 7-Day Automatic Retention Pruning | Scheduled cron `exports:prune-expired` purges expired physical archives |
| **Unauthorized Exfiltration** | Immutable Audit Trail | Both `data_export.completed` and `data_export.downloaded` events logged in `security_audit_events` |
| **Credential Leakage** | Structural Key Scrubbing | Passwords, tokens, API keys, and session secrets are omitted from the export builder |

---

## 2. Encryption at Rest Pipeline

In `app/Domains/Export/Services/TenantDataExportService.php`:

```php
// Calculate SHA-256 integrity checksum over the unencrypted package
$rawJson = json_encode($exportPackage, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT);
$checksum = hash('sha256', $rawJson);

// Encrypt the archive package with authenticated AES-256-GCM
$encryptedEnvelope = $this->crypto->encryptPayload($rawJson, 'CLINICAL_ENC_KEY_V1');

// Store in non-public local storage disk
$fileName = "tenant-export-{$tenantId}-{$scope}-{$export->id}.json.enc";
Storage::disk('local')->put($fileName, $encryptedEnvelope);
```

### Decryption on Authorized Download

In `app/Http/Controllers/Web/FrontendFoundationController.php`:

```php
$rawPayload = Storage::disk('local')->get((string) $exportModel->archive_path);
$decrypted = $crypto->decryptPayload($rawPayload);

// Verify SHA-256 integrity check against stored database checksum
$calculatedChecksum = hash('sha256', $decrypted);
if (! hash_equals((string) $exportModel->checksum, $calculatedChecksum)) {
    abort(500, 'Export archive checksum mismatch. File integrity compromised.');
}

// Log immutable security audit event
SecurityAuditEvent::create([
    'tenant_id' => $exportModel->tenant_id,
    'branch_id' => $exportModel->branch_id,
    'actor_type' => 'user',
    'actor_id' => $user->id,
    'action' => 'data_export.downloaded',
    'resource_type' => 'data_export',
    'resource_id' => (string) $exportModel->id,
    'ip_address' => $request->ip() ?? '127.0.0.1',
    'context' => [
        'export_id' => $exportModel->id,
        'scope' => $exportModel->scope,
        'checksum' => $exportModel->checksum,
    ],
    'occurred_at' => now(),
]);
```

---

## 3. Retention & Pruning Lifecycle

Export archives are retained for **7 calendar days** (`expires_at = now()->addDays(7)`).

### Scheduled Artisan Command
Command: `php artisan exports:prune-expired` (`app/Console/Commands/PruneExpiredExportsCommand.php`)  
Schedule: Registered in `routes/console.php` to run daily:

```php
\Illuminate\Support\Facades\Schedule::command('exports:prune-expired')->daily();
```

When pruned:
1. Physical archive files (`.json.enc`) are permanently deleted from disk storage.
2. The database record is transitioned to `status = 'expired'`.
3. Subsequent download requests return HTTP 410 Gone.

---

## 4. Verification Evidence

Verified in `ClinicalDataExportIntegrityTest::test_expired_export_is_rejected_with_410_and_pruned_by_retention_command`:
- Manually backdated export tested.
- `exports:prune-expired` invoked.
- Physical file confirmed deleted from storage.
- Download route confirmed to return HTTP 410 Gone.
