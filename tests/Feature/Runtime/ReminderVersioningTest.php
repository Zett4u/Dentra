<?php

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use Illuminate\Database\QueryException;
use Mockery;
use RuntimeException;
use Tests\TestCase;

class ReminderVersioningTest extends TestCase
{
    public function test_reminder_versioning_and_uniqueness_on_rescheduling(): void
    {
        $tenant = Tenant::create(['name' => 'Version Clinic', 'slug' => 'version', 'status' => 'active']);

        $tokenService = new ActionTokenService;
        $mockCapability = Mockery::mock(CapabilityResolver::class);
        $mockOutbox = Mockery::mock(OutboxRelayService::class);

        $engine = new ReminderEngineService($tokenService, $mockCapability, $mockOutbox);

        // 1. Appointment #892, Version 1: Schedule 24h reminder
        $instanceV1 = $engine->scheduleReminderInstance(
            tenantId: $tenant->id,
            appointmentId: 892,
            appointmentVersion: 1,
            ruleId: '24h_before',
            scheduledFor: now()->addDay(),
            metadata: ['recipient_phone' => '+15550001']
        );

        $this->assertEquals(1, $instanceV1->appointment_version);
        $this->assertEquals('scheduled', $instanceV1->status);

        // 2. Duplicate prevention: Attempt to insert duplicate for Version 1 and same rule
        $duplicateAttempt = $engine->scheduleReminderInstance(
            tenantId: $tenant->id,
            appointmentId: 892,
            appointmentVersion: 1,
            ruleId: '24h_before',
            scheduledFor: now()->addDay()
        );

        // Should return the exact same instance, no duplicate rows
        $this->assertEquals($instanceV1->id, $duplicateAttempt->id);
        $this->assertEquals(1, ReminderInstance::where('appointment_id', 892)->count());

        // Raw database level duplicate check for unique constraint enforcement
        $this->expectException(QueryException::class);
        ReminderInstance::create([
            'tenant_id' => $tenant->id,
            'appointment_id' => 892,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now()->addDay(),
            'status' => 'scheduled',
        ]);
    }

    public function test_rescheduling_increments_version_and_invalidates_prior_reminders_and_tokens(): void
    {
        $tenant = Tenant::create(['name' => 'Reschedule Clinic', 'slug' => 'resched', 'status' => 'active']);

        $tokenService = new ActionTokenService;
        $mockCapability = Mockery::mock(CapabilityResolver::class);
        $mockOutbox = Mockery::mock(OutboxRelayService::class);

        $engine = new ReminderEngineService($tokenService, $mockCapability, $mockOutbox);

        // Version 1 reminder
        $instanceV1 = $engine->scheduleReminderInstance(
            tenantId: $tenant->id,
            appointmentId: 892,
            appointmentVersion: 1,
            ruleId: '24h_before',
            scheduledFor: now()->addDay(),
            metadata: ['recipient_phone' => '+15550001']
        );

        // Generate action token for Version 1
        $tokenV1 = $tokenService->generateToken($tenant->id, 892, 1, 'confirm');

        // Validates against version 1
        $validated = $tokenService->validateToken($tokenV1, currentAppointmentVersion: 1);
        $this->assertEquals(1, $validated['appointment_version']);

        // Now Appointment #892 is rescheduled -> Version becomes 2
        $instanceV2 = $engine->scheduleReminderInstance(
            tenantId: $tenant->id,
            appointmentId: 892,
            appointmentVersion: 2,
            ruleId: '24h_before',
            scheduledFor: now()->addDays(3),
            metadata: ['recipient_phone' => '+15550001']
        );

        // Prior version 1 reminder must be invalidated
        $this->assertEquals('invalidated', $instanceV1->fresh()->status);

        // New version 2 reminder is active
        $this->assertEquals('scheduled', $instanceV2->status);
        $this->assertEquals(2, $instanceV2->appointment_version);

        // Both exist in database with their distinct versions
        $this->assertEquals(2, ReminderInstance::where('appointment_id', 892)->count());

        // Token from Version 1 must now be REJECTED when validated against current version (2)
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Token is invalid');
        $tokenService->validateToken($tokenV1, currentAppointmentVersion: 2);
    }

    public function test_action_tokens_are_strictly_single_use(): void
    {
        $tokenService = new ActionTokenService;

        $token = $tokenService->generateToken(1, 892, 1, 'confirm');

        // 1st validation: succeeds
        $validated = $tokenService->validateToken($token, currentAppointmentVersion: 1);
        $this->assertEquals('confirm', $validated['action']);

        // Consume token
        $tokenService->consumeToken($validated);

        // 2nd validation: MUST fail (single-use)
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('already been consumed');
        $tokenService->validateToken($token, currentAppointmentVersion: 1);
    }
}
