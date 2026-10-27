<?php

namespace App\Domains\Document\Contracts;

interface MedicalDocumentStorageInterface
{
    /**
     * Store a medical document under strict tenant isolation.
     */
    public function storeDocument(int $tenantId, int $patientId, string $filename, string $content, string $mimeType = 'application/pdf'): string;

    /**
     * Retrieve document contents ensuring caller's tenant matches stored path.
     */
    public function getDocumentContent(int $tenantId, string $storagePath): string;

    /**
     * Generate a short-lived authorized access URL/token for a medical document.
     */
    public function generateAuthorizedAccessUrl(int $tenantId, string $storagePath, int $userId, int $ttlSeconds = 300): string;

    /**
     * Delete a medical document within tenant boundary.
     */
    public function deleteDocument(int $tenantId, string $storagePath): bool;
}
