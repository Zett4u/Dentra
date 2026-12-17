<?php

namespace App\Domains\Document\Services;

use App\Domains\Document\Contracts\MedicalDocumentStorageInterface;
use App\Models\VisitAttachment;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use RuntimeException;

class MedicalDocumentStorageService implements MedicalDocumentStorageInterface
{
    public function __construct(
        private readonly SecurityAuditService $auditService,
        private readonly string $disk = 'local' // Bound to app/private disk
    ) {}

    /**
     * Store a medical document securely under tenant-isolated directory structure.
     */
    public function storeDocument(
        int $tenantId,
        int $patientId,
        string $filename,
        string $content,
        string $mimeType = 'application/pdf'
    ): string {
        $cleanFilename = Str::slug(pathinfo($filename, PATHINFO_FILENAME)).'.'.pathinfo($filename, PATHINFO_EXTENSION);
        $uniqueId = Str::uuid()->toString();

        $storagePath = "tenants/{$tenantId}/patients/{$patientId}/documents/{$uniqueId}_{$cleanFilename}";

        // Enforce private non-public storage
        Storage::disk($this->disk)->put($storagePath, $content, 'private');

        $this->auditService->logSecurityEvent(
            actorType: 'system',
            actorId: null,
            action: 'medical_document.stored',
            tenantId: $tenantId,
            resourceType: 'MedicalDocument',
            resourceId: $storagePath,
            context: [
                'patient_id' => $patientId,
                'sha256' => hash('sha256', $content),
                'mime_type' => $mimeType,
            ]
        );

        return $storagePath;
    }

    /**
     * Retrieve document contents, fail-closed against cross-tenant path traversal.
     */
    public function getDocumentContent(int $tenantId, string $storagePath): string
    {
        if (str_starts_with($storagePath, 'quarantine/')) {
            throw new RuntimeException('Access denied: Quarantined documents cannot be read.');
        }

        $this->verifyTenantPathIsolation($tenantId, $storagePath);

        $attachment = VisitAttachment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('file_path', $storagePath)
            ->first();
        if ($attachment && ! $attachment->isScanClean()) {
            throw new RuntimeException('Access denied: Attachment has not passed malware scanning.');
        }

        if (! Storage::disk($this->disk)->exists($storagePath)) {
            throw new RuntimeException("Medical document not found: {$storagePath}");
        }

        $this->auditService->logSecurityEvent(
            actorType: 'system',
            actorId: null,
            action: 'medical_document.read',
            tenantId: $tenantId,
            resourceType: 'MedicalDocument',
            resourceId: $storagePath
        );

        return Storage::disk($this->disk)->get($storagePath);
    }

    /**
     * Generate short-lived signed access URL (e.g. 5 minutes TTL).
     */
    public function generateAuthorizedAccessUrl(int $tenantId, string $storagePath, int $userId, int $ttlSeconds = 300): string
    {
        $this->verifyTenantPathIsolation($tenantId, $storagePath);

        $url = URL::temporarySignedRoute(
            'api.documents.download',
            now()->addSeconds($ttlSeconds),
            [
                'path' => base64_encode($storagePath),
                'user_id' => $userId,
            ]
        );

        return $url;
    }

    /**
     * Delete document within tenant boundary.
     */
    public function deleteDocument(int $tenantId, string $storagePath): bool
    {
        $this->verifyTenantPathIsolation($tenantId, $storagePath);

        if (Storage::disk($this->disk)->exists($storagePath)) {
            $deleted = Storage::disk($this->disk)->delete($storagePath);

            $this->auditService->logSecurityEvent(
                actorType: 'system',
                actorId: null,
                action: 'medical_document.deleted',
                tenantId: $tenantId,
                resourceType: 'MedicalDocument',
                resourceId: $storagePath
            );

            return $deleted;
        }

        return false;
    }

    /**
     * Fail-closed tenant path verification.
     */
    private function verifyTenantPathIsolation(int $tenantId, string $storagePath): void
    {
        // Path traversal / cross-tenant check
        $expectedPrefix = "tenants/{$tenantId}/";

        if (! str_starts_with($storagePath, $expectedPrefix) || str_contains($storagePath, '..')) {
            $this->auditService->logSecurityEvent(
                actorType: 'system',
                actorId: null,
                action: 'medical_document.cross_tenant_access_blocked',
                tenantId: $tenantId,
                context: ['attempted_path' => $storagePath]
            );

            throw new RuntimeException("Access denied: Storage path does not belong to tenant {$tenantId}.");
        }
    }
}
