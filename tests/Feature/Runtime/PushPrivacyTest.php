<?php

namespace Tests\Feature\Runtime;

use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Realtime\Services\OutboxRelayService;
use Mockery;
use Tests\TestCase;

class PushPrivacyTest extends TestCase
{
    public function test_web_push_payload_strictly_excludes_patient_names_and_phi(): void
    {
        $mockOutbox = Mockery::mock(OutboxRelayService::class);
        $orchestrator = new NotificationOrchestratorService($mockOutbox);

        $payload = $orchestrator->buildPrivacySafePushPayload(
            category: 'appointments',
            referenceId: 892,
            notificationId: 45
        );

        // 1. Must contain only generic, non-PHI alert information
        $this->assertEquals('New Clinic Update', $payload['title']);
        $this->assertEquals('You have a new update in Xoftware Clinic.', $payload['body']);
        $this->assertEquals('appointments', $payload['category']);
        $this->assertEquals(892, $payload['reference_id']);
        $this->assertEquals(45, $payload['notification_id']);

        // 2. Strict Prohibition: Ensure forbidden PHI keys never exist in payload
        $forbiddenKeys = [
            'patient_name',
            'patient_first_name',
            'patient_last_name',
            'diagnosis',
            'clinical_notes',
            'medical_history',
            'doctor_name',
            'treatment',
            'procedure',
            'prescription',
        ];

        foreach ($forbiddenKeys as $key) {
            $this->assertArrayNotHasKey($key, $payload);
        }

        // 3. Ensure serialized string contains no medical or patient keywords
        $serialized = json_encode($payload);
        $this->assertStringNotContainsString('Juan', $serialized);
        $this->assertStringNotContainsString('Dental', $serialized);
        $this->assertStringNotContainsString('Surgery', $serialized);
        $this->assertStringNotContainsString('Caries', $serialized);
    }
}
