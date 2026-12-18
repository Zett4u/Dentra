<?php

declare(strict_types=1);

namespace App\Domains\Document\Services;

use App\Models\VisitAttachment;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

class ClinicalAttachmentScannerService
{
    /**
     * Canonical magic-byte rules keyed by normalized extension / media type.
     *
     * @var array<string, array{mime: string, extensions: array<int, string>}>
     */
    private const ALLOWED_TYPE_MAP = [
        'jpeg' => ['mime' => 'image/jpeg', 'extensions' => ['jpg', 'jpeg']],
        'png' => ['mime' => 'image/png', 'extensions' => ['png']],
        'gif' => ['mime' => 'image/gif', 'extensions' => ['gif']],
        'webp' => ['mime' => 'image/webp', 'extensions' => ['webp']],
        'pdf' => ['mime' => 'application/pdf', 'extensions' => ['pdf']],
    ];

    public function __construct(
        private readonly SecurityAuditService $auditService,
    ) {}

    /**
     * Quarantine incoming upload bytes, validate strict magic-byte headers and size limits,
     * execute ClamAV INSTREAM scan (fail-closed in production or when enabled), and promote
     * clean files to the private final destination path.
     *
     * @param  array<int, string>  $allowedExtensions
     * @return array{
     *     status: string,
     *     storage_path: string,
     *     sha256: string,
     *     mime_type: string,
     *     extension: string,
     *     file_size: int,
     *     scan_engine: string,
     *     scan_error_reason: ?string,
     *     scanned_at: ?CarbonImmutable
     * }
     */
    public function quarantineValidateAndScanUpload(
        UploadedFile $file,
        int $tenantId,
        string $finalRelativePath,
        array $allowedExtensions,
        string $fieldName = 'file',
        ?int $actorId = null,
        ?int $patientId = null,
        ?int $visitId = null,
        ?int $branchId = null,
        bool $enforceExtensionMatch = true,
    ): array {
        $realPath = $file->getRealPath();
        $bytes = is_string($realPath) && $realPath !== '' ? @file_get_contents($realPath) : false;
        if ($bytes === false) {
            throw ValidationException::withMessages([
                $fieldName => ['Uploaded attachment file could not be read safely.'],
            ]);
        }

        return $this->quarantineValidateAndScanBytes(
            bytes: $bytes,
            originalFilename: (string) $file->getClientOriginalName(),
            tenantId: $tenantId,
            finalRelativePath: $finalRelativePath,
            allowedExtensions: $allowedExtensions,
            fieldName: $fieldName,
            actorId: $actorId,
            patientId: $patientId,
            visitId: $visitId,
            branchId: $branchId,
            enforceExtensionMatch: $enforceExtensionMatch,
        );
    }

    /**
     * @param  array<int, string>  $allowedExtensions
     * @return array{
     *     status: string,
     *     storage_path: string,
     *     sha256: string,
     *     mime_type: string,
     *     extension: string,
     *     file_size: int,
     *     scan_engine: string,
     *     scan_error_reason: ?string,
     *     scanned_at: ?CarbonImmutable
     * }
     */
    public function quarantineValidateAndScanBytes(
        string $bytes,
        string $originalFilename,
        int $tenantId,
        string $finalRelativePath,
        array $allowedExtensions,
        string $fieldName = 'file',
        ?int $actorId = null,
        ?int $patientId = null,
        ?int $visitId = null,
        ?int $branchId = null,
        bool $enforceExtensionMatch = true,
    ): array {
        $maxBytes = (int) config('security.clinical_attachments.max_bytes', 10 * 1024 * 1024);
        $byteLength = strlen($bytes);

        if ($byteLength === 0) {
            throw ValidationException::withMessages([
                $fieldName => ['Uploaded attachment cannot be empty.'],
            ]);
        }

        if ($byteLength > $maxBytes) {
            throw ValidationException::withMessages([
                $fieldName => ['Uploaded attachment exceeds the maximum allowed size of 10MB.'],
            ]);
        }

        if (! str_starts_with($finalRelativePath, "tenants/{$tenantId}/") || str_contains($finalRelativePath, '..')) {
            throw new \RuntimeException('QUARANTINE_PATH_VIOLATION: Refusing non-tenant target path.');
        }

        $detected = $this->detectAndVerifyMagicType($bytes, $originalFilename, $allowedExtensions, $fieldName, $enforceExtensionMatch);
        $sha256 = hash('sha256', $bytes);

        $quarantinePrefix = trim((string) config('security.clinical_attachments.quarantine_prefix', 'quarantine'), '/');
        $quarantinePath = sprintf(
            '%s/tenants/%d/%s_%s.%s',
            $quarantinePrefix,
            $tenantId,
            now()->format('YmdHis'),
            Str::uuid()->toString(),
            $detected['extension']
        );

        $disk = Storage::disk('local');
        if (! $disk->put($quarantinePath, $bytes)) {
            throw new \RuntimeException('Unable to write uploaded attachment into private quarantine storage.');
        }
        $this->enforcePrivateFilePermissions($disk->path($quarantinePath));

        $this->logAudit($actorId, 'clinical_attachment.quarantined', $tenantId, $branchId, $patientId, null, [
            'visit_id' => $visitId,
            'sha256' => $sha256,
            'mime_type' => $detected['mime'],
            'file_size' => $byteLength,
        ]);

        // Replace extension placeholder if caller gave a generic path suffix
        $resolvedFinalPath = $this->normalizeFinalExtension($finalRelativePath, $detected['extension']);

        $scanResult = $this->runConfiguredScan($bytes, $detected['mime']);

        if ($scanResult['status'] === VisitAttachment::SCAN_STATUS_CLEAN) {
            $disk->makeDirectory(dirname($resolvedFinalPath));
            if (! $disk->move($quarantinePath, $resolvedFinalPath)) {
                $disk->delete($quarantinePath);
                throw new \RuntimeException('Unable to promote scanned attachment from quarantine to private storage.');
            }
            $this->enforcePrivateFilePermissions($disk->path($resolvedFinalPath));

            return [
                'status' => VisitAttachment::SCAN_STATUS_CLEAN,
                'storage_path' => $resolvedFinalPath,
                'sha256' => $sha256,
                'mime_type' => $detected['mime'],
                'extension' => $detected['extension'],
                'file_size' => $byteLength,
                'scan_engine' => $scanResult['engine'],
                'scan_error_reason' => null,
                'scanned_at' => now()->toImmutable(),
            ];
        }

        if ($scanResult['status'] === VisitAttachment::SCAN_STATUS_INFECTED) {
            // Destroy infected quarantine payload immediately so malware cannot linger on disk
            $disk->delete($quarantinePath);

            Log::error('CRITICAL SECURITY ALERT: Malware detected in clinical attachment upload.', [
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'sha256' => $sha256,
                'scan_engine' => $scanResult['engine'],
                'signature' => $scanResult['reason'],
            ]);

            $this->logAudit($actorId, 'clinical_attachment.scan_infected', $tenantId, $branchId, $patientId, null, [
                'visit_id' => $visitId,
                'sha256' => $sha256,
                'scan_engine' => $scanResult['engine'],
                'signature' => Str::limit((string) $scanResult['reason'], 160),
            ]);

            return [
                'status' => VisitAttachment::SCAN_STATUS_INFECTED,
                'storage_path' => $quarantinePath,
                'sha256' => $sha256,
                'mime_type' => $detected['mime'],
                'extension' => $detected['extension'],
                'file_size' => $byteLength,
                'scan_engine' => $scanResult['engine'],
                'scan_error_reason' => $scanResult['reason'],
                'scanned_at' => now()->toImmutable(),
            ];
        }

        // Fail-closed: scan_error keeps bytes inside non-servable quarantine directory
        Log::error('ClamAV clinical attachment scan failed closed; payload held in quarantine.', [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'sha256' => $sha256,
            'scan_engine' => $scanResult['engine'],
            'reason' => $scanResult['reason'],
        ]);

        return [
            'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
            'storage_path' => $quarantinePath,
            'sha256' => $sha256,
            'mime_type' => $detected['mime'],
            'extension' => $detected['extension'],
            'file_size' => $byteLength,
            'scan_engine' => $scanResult['engine'],
            'scan_error_reason' => $scanResult['reason'],
            'scanned_at' => null,
        ];
    }

    /**
     * Re-scan a quarantined pending/scan_error attachment and promote it to final private storage when clean.
     */
    public function rescanQuarantinedAttachment(VisitAttachment $attachment): VisitAttachment
    {
        $disk = Storage::disk('local');
        if (! $disk->exists($attachment->file_path)) {
            $attachment->forceFill([
                'scan_status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                'scan_error_reason' => 'QUARANTINE_FILE_MISSING',
            ])->save();

            return $attachment->fresh();
        }

        $bytes = $disk->get($attachment->file_path);
        if (! is_string($bytes) || $bytes === '') {
            $attachment->forceFill([
                'scan_status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                'scan_error_reason' => 'QUARANTINE_FILE_UNREADABLE',
            ])->save();

            return $attachment->fresh();
        }

        $detected = $this->detectAndVerifyMagicType($bytes, (string) $attachment->file_name, ['jpeg', 'jpg', 'png', 'webp', 'gif', 'pdf'], 'file');
        $scanResult = $this->runConfiguredScan($bytes, $detected['mime']);
        $sha256 = hash('sha256', $bytes);

        if ($scanResult['status'] === VisitAttachment::SCAN_STATUS_CLEAN) {
            $quarantinePath = (string) $attachment->file_path;
            $finalPath = $this->deriveFinalPathFromQuarantinedAttachment($attachment, $detected['extension']);

            if ($finalPath !== $quarantinePath) {
                $disk->makeDirectory(dirname($finalPath));
                if (! $disk->move($quarantinePath, $finalPath)) {
                    throw new \RuntimeException("Unable to promote attachment #{$attachment->id} from quarantine.");
                }
                $this->enforcePrivateFilePermissions($disk->path($finalPath));
            }

            $attachment->forceFill([
                'file_path' => $finalPath,
                'sha256' => $sha256,
                'mime_type' => $detected['mime'],
                'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN,
                'scanned_at' => now(),
                'scan_engine' => $scanResult['engine'],
                'scan_error_reason' => null,
            ])->save();

            $this->logAudit(null, 'clinical_attachment.scan_clean', (int) $attachment->tenant_id, $attachment->branch_id ? (int) $attachment->branch_id : null, (int) $attachment->patient_id, (int) $attachment->id, [
                'visit_id' => $attachment->visit_id,
                'sha256' => $sha256,
                'scan_engine' => $scanResult['engine'],
            ]);

            return $attachment->fresh();
        }

        if ($scanResult['status'] === VisitAttachment::SCAN_STATUS_INFECTED) {
            $disk->delete($attachment->file_path);
            $attachment->forceFill([
                'sha256' => $sha256,
                'scan_status' => VisitAttachment::SCAN_STATUS_INFECTED,
                'scanned_at' => now(),
                'scan_engine' => $scanResult['engine'],
                'scan_error_reason' => $scanResult['reason'],
            ])->save();

            $this->logAudit(null, 'clinical_attachment.scan_infected', (int) $attachment->tenant_id, $attachment->branch_id ? (int) $attachment->branch_id : null, (int) $attachment->patient_id, (int) $attachment->id, [
                'visit_id' => $attachment->visit_id,
                'sha256' => $sha256,
                'scan_engine' => $scanResult['engine'],
                'signature' => Str::limit((string) $scanResult['reason'], 160),
            ]);

            return $attachment->fresh();
        }

        $attachment->forceFill([
            'sha256' => $sha256,
            'scan_status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
            'scan_engine' => $scanResult['engine'],
            'scan_error_reason' => $scanResult['reason'],
        ])->save();

        $this->logAudit(null, 'clinical_attachment.scan_failed', (int) $attachment->tenant_id, $attachment->branch_id ? (int) $attachment->branch_id : null, (int) $attachment->patient_id, (int) $attachment->id, [
            'visit_id' => $attachment->visit_id,
            'sha256' => $sha256,
            'scan_engine' => $scanResult['engine'],
            'reason' => Str::limit((string) $scanResult['reason'], 160),
        ]);

        return $attachment->fresh();
    }

    /**
     * Assert an attachment passed malware scanning before any download or preview endpoint serves bytes.
     */
    public function assertDownloadAllowed(VisitAttachment $attachment, ?int $actorId = null): void
    {
        if ($attachment->isScanClean()) {
            return;
        }

        $this->logAudit(
            $actorId,
            'clinical_attachment.download_blocked_quarantined',
            (int) $attachment->tenant_id,
            $attachment->branch_id ? (int) $attachment->branch_id : null,
            (int) $attachment->patient_id,
            (int) $attachment->id,
            [
                'visit_id' => $attachment->visit_id,
                'scan_status' => (string) ($attachment->scan_status ?: VisitAttachment::SCAN_STATUS_PENDING),
            ]
        );

        abort(423, 'CLINICAL_ATTACHMENT_QUARANTINED: Attachment has not passed malware scanning and cannot be accessed.');
    }

    /**
     * Strictly verify magic bytes and finfo MIME type independent of client headers/extensions.
     *
     * @param  array<int, string>  $allowedExtensions
     * @return array{type: string, mime: string, extension: string}
     */
    public function detectAndVerifyMagicType(
        string $bytes,
        string $originalFilename,
        array $allowedExtensions,
        string $fieldName = 'file',
        bool $enforceExtensionMatch = true,
    ): array {
        // Reject executable or script payloads / polyglot leading markers immediately
        $headSlice = substr($bytes, 0, 512);
        if (
            str_starts_with($headSlice, "\x7FELF")
            || str_starts_with($headSlice, 'MZ')
            || str_starts_with(ltrim($headSlice), '#!')
            || preg_match('/<\?php|<\?=|<script\b|<svg\b/i', $headSlice) === 1
        ) {
            throw ValidationException::withMessages([
                $fieldName => ['Executable, script, or SVG payloads are strictly prohibited.'],
            ]);
        }

        $detectedKey = $this->matchMagicSignature($bytes);
        if ($detectedKey === null) {
            throw ValidationException::withMessages([
                $fieldName => ['Uploaded file signature does not match an allowed clinical image or PDF format.'],
            ]);
        }

        $spec = self::ALLOWED_TYPE_MAP[$detectedKey];
        $allowedNormalized = array_map(static fn (string $ext): string => strtolower($ext), $allowedExtensions);
        $canonicalExtension = $spec['extensions'][0] === 'jpg' && in_array('jpg', $allowedNormalized, true)
            ? 'jpg'
            : $spec['extensions'][0];

        $typePermitted = count(array_intersect($spec['extensions'], $allowedNormalized)) > 0;
        if (! $typePermitted) {
            throw ValidationException::withMessages([
                $fieldName => ["File type '{$spec['mime']}' is not allowed for this clinical endpoint."],
            ]);
        }

        // Reject filename extension spoofing (e.g. "shell.php" or "report.pdf" containing JPEG bytes) unless legacy migration mode explicitly normalizes historical filenames
        $clientExt = strtolower((string) pathinfo($originalFilename, PATHINFO_EXTENSION));
        if ($enforceExtensionMatch && $clientExt !== '' && ! in_array($clientExt, $spec['extensions'], true)) {
            throw ValidationException::withMessages([
                $fieldName => ["Uploaded filename extension '.{$clientExt}' does not match verified file content ({$spec['mime']})."],
            ]);
        }

        // Cross-check with libmagic (finfo) to catch polyglots or malformed headers
        if (class_exists(\finfo::class)) {
            $finfo = new \finfo(FILEINFO_MIME_TYPE);
            $finfoMime = $finfo->buffer($bytes);
            if (is_string($finfoMime) && $finfoMime !== '' && $finfoMime !== 'application/octet-stream') {
                $acceptedFinfo = [$spec['mime']];
                if ($detectedKey === 'pdf') {
                    $acceptedFinfo[] = 'application/x-pdf';
                }
                if (! in_array(strtolower($finfoMime), $acceptedFinfo, true)) {
                    throw ValidationException::withMessages([
                        $fieldName => ["Uploaded file MIME signature '{$finfoMime}' failed verification against '{$spec['mime']}'."],
                    ]);
                }
            }
        }

        return [
            'type' => $detectedKey,
            'mime' => $spec['mime'],
            'extension' => $clientExt !== '' ? $clientExt : $canonicalExtension,
        ];
    }

    /**
     * Scan raw bytes via ClamAV INSTREAM protocol (TCP or Unix socket).
     *
     * @return array{status: string, engine: string, reason: ?string}
     */
    public function scanBytesWithClamAv(string $bytes): array
    {
        $clamConfig = (array) config('security.clinical_attachments.clamav', []);
        $driver = (string) ($clamConfig['driver'] ?? 'tcp');
        $host = (string) ($clamConfig['host'] ?? 'clamav');
        $port = (int) ($clamConfig['port'] ?? 3310);
        $socketPath = (string) ($clamConfig['socket'] ?? '/var/run/clamav/clamd.ctl');
        $timeout = max(1.0, (float) ($clamConfig['timeout'] ?? 10.0));
        $chunkBytes = max(1024, min(1048576, (int) ($clamConfig['chunk_bytes'] ?? 65536)));

        $endpoint = $driver === 'socket' ? "unix://{$socketPath}" : "tcp://{$host}:{$port}";

        $errno = 0;
        $errstr = '';
        $stream = @stream_socket_client($endpoint, $errno, $errstr, $timeout);
        if (! is_resource($stream)) {
            return [
                'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                'engine' => 'clamav',
                'reason' => "CLAMAV_UNAVAILABLE: {$errstr} ({$errno})",
            ];
        }

        try {
            stream_set_timeout($stream, (int) ceil($timeout));

            $written = $this->writeAll($stream, "zINSTREAM\0");
            if (! $written) {
                return [
                    'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                    'engine' => 'clamav',
                    'reason' => 'CLAMAV_WRITE_FAILED',
                ];
            }

            $total = strlen($bytes);
            $offset = 0;
            while ($offset < $total) {
                $chunk = substr($bytes, $offset, $chunkBytes);
                $frame = pack('N', strlen($chunk)).$chunk;
                if (! $this->writeAll($stream, $frame)) {
                    return [
                        'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                        'engine' => 'clamav',
                        'reason' => 'CLAMAV_STREAM_WRITE_INTERRUPTED',
                    ];
                }
                $offset += strlen($chunk);
            }

            if (! $this->writeAll($stream, "\0\0\0\0")) {
                return [
                    'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                    'engine' => 'clamav',
                    'reason' => 'CLAMAV_TERMINATOR_FAILED',
                ];
            }

            $response = '';
            while (! feof($stream)) {
                $buf = @fread($stream, 4096);
                $meta = stream_get_meta_data($stream);
                if (! empty($meta['timed_out'])) {
                    return [
                        'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                        'engine' => 'clamav',
                        'reason' => 'CLAMAV_TIMEOUT',
                    ];
                }
                if ($buf === false || $buf === '') {
                    break;
                }
                $response .= $buf;
                if (str_contains($response, "\0") || str_contains($response, "\n")) {
                    break;
                }
            }

            $normalized = trim(str_replace("\0", '', $response));
            if ($normalized === '') {
                return [
                    'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                    'engine' => 'clamav',
                    'reason' => 'CLAMAV_EMPTY_RESPONSE',
                ];
            }

            if (preg_match('/^stream:\s*OK$/i', $normalized) === 1) {
                return [
                    'status' => VisitAttachment::SCAN_STATUS_CLEAN,
                    'engine' => 'clamav',
                    'reason' => null,
                ];
            }

            if (preg_match('/^stream:\s*(.+?)\s+FOUND$/i', $normalized, $matches) === 1) {
                return [
                    'status' => VisitAttachment::SCAN_STATUS_INFECTED,
                    'engine' => 'clamav',
                    'reason' => Str::limit($matches[1], 180),
                ];
            }

            return [
                'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                'engine' => 'clamav',
                'reason' => 'CLAMAV_ERROR: '.Str::limit($normalized, 180),
            ];
        } catch (Throwable $e) {
            return [
                'status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR,
                'engine' => 'clamav',
                'reason' => 'CLAMAV_EXCEPTION: '.Str::limit($e->getMessage(), 180),
            ];
        } finally {
            if (is_resource($stream)) {
                @fclose($stream);
            }
        }
    }

    /**
     * @return array{status: string, engine: string, reason: ?string}
     */
    private function runConfiguredScan(string $bytes, string $mime): array
    {
        $clamEnabled = (bool) config('security.clinical_attachments.clamav.enabled', true);
        $failClosed = (bool) config('security.clinical_attachments.clamav.fail_closed', true);
        $mustRunClamAv = $clamEnabled || app()->environment(['production', 'staging']);

        if ($mustRunClamAv) {
            $result = $this->scanBytesWithClamAv($bytes);
            if ($result['status'] !== VisitAttachment::SCAN_STATUS_SCAN_ERROR || $failClosed || app()->environment(['production', 'staging'])) {
                return $result;
            }
        }

        // Only local/testing environments with CLAMAV_ENABLED=false may complete with magic-byte validation alone
        return [
            'status' => VisitAttachment::SCAN_STATUS_CLEAN,
            'engine' => 'magic_byte_only_nonprod',
            'reason' => "Verified {$mime} without clamd in non-production.",
        ];
    }

    private function matchMagicSignature(string $bytes): ?string
    {
        if (str_starts_with($bytes, "\xFF\xD8\xFF")) {
            return 'jpeg';
        }

        if (str_starts_with($bytes, "\x89PNG\r\n\x1A\n")) {
            return 'png';
        }

        if (str_starts_with($bytes, 'GIF87a') || str_starts_with($bytes, 'GIF89a')) {
            return 'gif';
        }

        if (strlen($bytes) >= 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP') {
            return 'webp';
        }

        $headerWindow = ltrim(substr($bytes, 0, 1024), "\xEF\xBB\xBF \t\r\n");
        if (str_starts_with($headerWindow, '%PDF-')) {
            return 'pdf';
        }

        return null;
    }

    private function normalizeFinalExtension(string $path, string $verifiedExtension): string
    {
        $infoExt = pathinfo($path, PATHINFO_EXTENSION);
        if ($infoExt === '') {
            return $path.'.'.$verifiedExtension;
        }

        return $path;
    }

    private function deriveFinalPathFromQuarantinedAttachment(VisitAttachment $attachment, string $ext): string
    {
        $safeBase = preg_replace('/[^A-Za-z0-9._-]/', '_', (string) $attachment->file_name) ?: ('attachment.'.$ext);
        if ($attachment->visit_id) {
            return sprintf(
                'tenants/%d/encounters/%d/%s_%s_%d.%s',
                (int) $attachment->tenant_id,
                (int) $attachment->visit_id,
                $attachment->attachment_type ?: 'other',
                Str::random(12),
                (int) $attachment->visit_id,
                $ext
            );
        }

        return sprintf(
            'tenants/%d/patients/%d/documents/%s_%s',
            (int) $attachment->tenant_id,
            (int) $attachment->patient_id,
            Str::uuid()->toString(),
            $safeBase
        );
    }

    private function enforcePrivateFilePermissions(string $fullPath): void
    {
        if (is_file($fullPath)) {
            @chmod($fullPath, 0640);
        }
        $dir = dirname($fullPath);
        if (is_dir($dir)) {
            @chmod($dir, 0750);
        }
    }

    /**
     * @param  resource  $stream
     */
    private function writeAll($stream, string $data): bool
    {
        $len = strlen($data);
        $written = 0;
        while ($written < $len) {
            $n = @fwrite($stream, substr($data, $written));
            if ($n === false || $n === 0) {
                return false;
            }
            $written += $n;
        }

        return true;
    }

    /**
     * @param  array<string, mixed>  $context
     */
    private function logAudit(
        ?int $actorId,
        string $action,
        int $tenantId,
        ?int $branchId,
        ?int $patientId,
        ?int $resourceId,
        array $context
    ): void {
        if ($branchId !== null && ! isset($context['branch_id'])) {
            $context['branch_id'] = $branchId;
        }
        if ($patientId !== null && ! isset($context['patient_id'])) {
            $context['patient_id'] = $patientId;
        }

        $this->auditService->logSecurityEvent(
            actorType: $actorId ? 'user' : 'system',
            actorId: $actorId,
            action: $action,
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: $resourceId,
            context: $context
        );
    }
}
