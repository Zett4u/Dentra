<?php

namespace Tests\Feature\Security;

use App\Domains\Privacy\Services\DataRetentionService;
use App\Domains\Privacy\Services\PrivacyProcessingInventoryService;
use Tests\TestCase;

class PrivacyAndDataRetentionTest extends TestCase
{
    public function test_privacy_processing_inventory_satisfies_philippine_dpa_requirements(): void
    {
        $inventoryService = new PrivacyProcessingInventoryService;
        $items = $inventoryService->getInventory();

        $this->assertNotEmpty($items);

        foreach ($items as $entry) {
            $this->assertArrayHasKey('data_category', $entry);
            $this->assertArrayHasKey('purpose', $entry);
            $this->assertArrayHasKey('activity', $entry);
            $this->assertArrayHasKey('controller', $entry);
            $this->assertArrayHasKey('processor', $entry);
            $this->assertArrayHasKey('legal_basis', $entry);
            $this->assertArrayHasKey('recipients', $entry);
            $this->assertArrayHasKey('retention', $entry);
            $this->assertArrayHasKey('controls', $entry);
            $this->assertArrayHasKey('rights', $entry);
        }
    }

    public function test_clinical_records_cannot_be_erased_within_7_year_retention_window(): void
    {
        $retentionService = new DataRetentionService;

        // Record created 3 years ago
        $threeYearsAgo = now()->subYears(3);
        $result = $retentionService->evaluatePatientErasure($threeYearsAgo);

        $this->assertFalse($result['can_erase'], 'Active clinical record must not be erasable within 7-year retention window.');
        $this->assertStringContainsString('mandatory 7-year retention', $result['reason']);
        $this->assertTrue($result['retention_expires_at']->isFuture());
    }

    public function test_clinical_records_are_eligible_for_erasure_after_7_years(): void
    {
        $retentionService = new DataRetentionService;

        // Record created 8 years ago
        $eightYearsAgo = now()->subYears(8);
        $result = $retentionService->evaluatePatientErasure($eightYearsAgo);

        $this->assertTrue($result['can_erase'], 'Record past 7 years may be safely erased upon DPA request.');
        $this->assertTrue($result['retention_expires_at']->isPast());
    }

    public function test_ephemeral_data_retention_expiry_evaluation(): void
    {
        $retentionService = new DataRetentionService;

        // Data export created 2 days ago (not expired, limit 7 days)
        $this->assertFalse($retentionService->isExpired('data_exports', now()->subDays(2)));

        // Data export created 10 days ago (expired)
        $this->assertTrue($retentionService->isExpired('data_exports', now()->subDays(10)));

        // Webhook idempotency created 5 days ago (not expired, limit 30 days)
        $this->assertFalse($retentionService->isExpired('processed_webhooks', now()->subDays(5)));

        // Webhook idempotency created 35 days ago (expired)
        $this->assertTrue($retentionService->isExpired('processed_webhooks', now()->subDays(35)));
    }

    public function test_patient_model_prevents_deletion_within_retention_window(): void
    {
        $tenant = \App\Models\Tenant::create([
            'name' => 'Retention Test Tenant',
            'slug' => 'retention-test',
            'status' => 'active',
        ]);

        $patient = \App\Models\Patient::create([
            'tenant_id' => $tenant->id,
            'first_name' => 'John',
            'last_name' => 'Doe',
            'chart_number' => 'CHART123',
            'status' => 'active',
        ]);
        $patient->created_at = now()->subYears(3); // within 7 years
        $patient->saveQuietly(); // save without triggering update events to bypass immutable checks

        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('Erasure denied');

        $patient->delete();
    }
}
