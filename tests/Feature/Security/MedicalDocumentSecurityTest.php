<?php

namespace Tests\Feature\Security;

use App\Domains\Document\Contracts\MedicalDocumentStorageInterface;
use App\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\TestCase;

class MedicalDocumentSecurityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private MedicalDocumentStorageInterface $storageService;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');

        $this->tenantA = Tenant::create(['name' => 'Doc Clinic A', 'slug' => 'doc-a', 'status' => 'active']);
        $this->tenantB = Tenant::create(['name' => 'Doc Clinic B', 'slug' => 'doc-b', 'status' => 'active']);

        $this->storageService = app(MedicalDocumentStorageInterface::class);
    }

    public function test_document_is_stored_under_private_disk_with_strict_tenant_path(): void
    {
        $path = $this->storageService->storeDocument(
            tenantId: $this->tenantA->id,
            patientId: 101,
            filename: 'lab_results.pdf',
            content: '%PDF-1.4 Mock Lab Results PHI',
            mimeType: 'application/pdf'
        );

        $this->assertStringStartsWith("tenants/{$this->tenantA->id}/patients/101/documents/", $path);
        Storage::disk('local')->assertExists($path);
    }

    public function test_same_tenant_document_read_succeeds(): void
    {
        $path = $this->storageService->storeDocument(
            tenantId: $this->tenantA->id,
            patientId: 101,
            filename: 'prescription.pdf',
            content: 'Amoxicillin 500mg'
        );

        $content = $this->storageService->getDocumentContent($this->tenantA->id, $path);
        $this->assertEquals('Amoxicillin 500mg', $content);
    }

    public function test_cross_tenant_document_access_strictly_fails_closed(): void
    {
        $pathA = $this->storageService->storeDocument(
            tenantId: $this->tenantA->id,
            patientId: 101,
            filename: 'radiology_scan.pdf',
            content: 'Chest X-Ray Normal'
        );

        // Tenant B attempts to read Tenant A's document
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("Access denied: Storage path does not belong to tenant {$this->tenantB->id}.");

        $this->storageService->getDocumentContent($this->tenantB->id, $pathA);
    }

    public function test_path_traversal_attempts_are_blocked(): void
    {
        $maliciousPath = "tenants/{$this->tenantA->id}/../../etc/passwd";

        $this->expectException(RuntimeException::class);
        $this->storageService->getDocumentContent($this->tenantA->id, $maliciousPath);
    }

    public function test_short_lived_authorized_access_url_generation(): void
    {
        $path = $this->storageService->storeDocument(
            tenantId: $this->tenantA->id,
            patientId: 101,
            filename: 'report.pdf',
            content: 'Clinical Report'
        );

        $url = $this->storageService->generateAuthorizedAccessUrl($this->tenantA->id, $path, 999, 300);

        $this->assertNotEmpty($url);
        $this->assertStringContainsString('signature=', $url);
        $this->assertStringContainsString('user_id=999', $url);
    }

    public function test_document_download_url_prevents_intra_tenant_bola(): void
    {
        $path = $this->storageService->storeDocument(
            tenantId: $this->tenantA->id,
            patientId: 101,
            filename: 'report.pdf',
            content: 'Clinical Report'
        );

        // Generate URL for user 999
        $url = $this->storageService->generateAuthorizedAccessUrl($this->tenantA->id, $path, 999, 300);

        // Extract relative URL for acting user
        $relativeUrl = str_replace(config('app.url'), '', $url);

        // Act as user 888 (different user, same tenant)
        $user888 = \App\Models\User::factory()->create();
        $this->tenantA->memberships()->create(['user_id' => $user888->id, 'role' => 'staff']);

        $response = $this->actingAs($user888, 'sanctum')
            ->withHeader('X-Tenant-ID', (string) $this->tenantA->id)
            ->get($relativeUrl);

        $response->assertStatus(403);
        $this->assertStringContainsString('Unauthorized', $response->content() ?: $response->exception->getMessage());
    }
}
