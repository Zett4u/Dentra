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

        // 1. Must contain category-specific, zero-PHI alert information without hardcoded tenant branding
        $this->assertEquals('Appointment Update', $payload['title']);
        $this->assertEquals('You have a new appointment update in your clinic.', $payload['body']);
        $this->assertStringNotContainsString('Xoftware Clinic', json_encode($payload));
        $this->assertEquals('appointments', $payload['category']);
        $this->assertEquals(892, $payload['reference_id']);
        $this->assertEquals(45, $payload['notification_id']);

        // 1b. Event-specific + multi-tenant naming isolates clinic identity without exposing PHI
        $tenantSpecific = $orchestrator->buildPrivacySafePushPayload(
            category: 'billing',
            referenceId: 501,
            notificationId: 88,
            eventType: 'billing.payment_failed',
            tenantName: 'Alpha Smile Clinic',
            tenantId: 42,
            priority: 'urgent',
        );
        $this->assertEquals('Payment Failed', $tenantSpecific['title']);
        $this->assertEquals('A payment transaction failed and needs attention in Alpha Smile Clinic.', $tenantSpecific['body']);
        $this->assertSame(42, $tenantSpecific['tenant_id']);
        $this->assertSame('urgent', $tenantSpecific['priority']);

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

        // 3. Ensure serialized string contains no medical or patient keywords and no default DENTRA logo leak
        $serialized = json_encode($payload);
        $this->assertStringNotContainsString('Juan', $serialized);
        $this->assertStringNotContainsString('Dental', $serialized);
        $this->assertStringNotContainsString('Surgery', $serialized);
        $this->assertStringNotContainsString('Caries', $serialized);
        $this->assertArrayNotHasKey('icon', $payload);
        $this->assertArrayNotHasKey('badge', $payload);

        // 4. Relative clinic-branded icons pass sanitization while external/traversal icons are dropped
        $brandedPayload = $orchestrator->buildPrivacySafePushPayload(
            category: 'appointments',
            tenantName: 'Alpha Smile Clinic',
            tenantId: 42,
            icon: '/storage/tenant_branding/42/pwa_192_test.png',
        );
        $this->assertSame('/storage/tenant_branding/42/pwa_192_test.png', $brandedPayload['icon']);
        $this->assertArrayNotHasKey('badge', $brandedPayload);

        $unsafeIconPayload = $orchestrator->buildPrivacySafePushPayload(
            category: 'appointments',
            icon: 'https://evil.example/evil.png',
            badge: '/../etc/passwd',
        );
        $this->assertArrayNotHasKey('icon', $unsafeIconPayload);
        $this->assertArrayNotHasKey('badge', $unsafeIconPayload);
    }
}
