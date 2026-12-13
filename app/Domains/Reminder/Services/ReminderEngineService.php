<?php

namespace App\Domains\Reminder\Services;

use App\Context\TenantContext;
use App\Domains\Notification\Services\ConsentService;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Reminder\Contracts\ReminderEngineInterface;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\NotificationDelivery;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Log;

class ReminderEngineService implements ReminderEngineInterface
{
    public const CHANNEL_CASCADE = ['messenger', 'sms', 'email'];

    private readonly ConsentService $consentService;

    public function __construct(
        private readonly ActionTokenService $actionTokenService,
        private readonly CapabilityResolver $capabilityResolver,
        private readonly OutboxRelayService $outboxRelayService,
        ?ConsentService $consentService = null
    ) {
        $this->consentService = $consentService ?? app(ConsentService::class);
    }

    /**
     * Create or retrieve a logical reminder occurrence bound to an appointment version.
     * Enforces UNIQUE(appointment_id, appointment_version, rule_id).
     */
    public function scheduleReminderInstance(
        int $tenantId,
        int $appointmentId,
        int $appointmentVersion,
        string $ruleId,
        CarbonInterface $scheduledFor,
        array $metadata = []
    ): ReminderInstance {
        // If this is a reschedule (version > 1), automatically invalidate earlier pending instances
        if ($appointmentVersion > 1) {
            $this->invalidateAppointmentReminders($appointmentId, $appointmentVersion);
        }

        return ReminderInstance::firstOrCreate(
            [
                'appointment_id' => $appointmentId,
                'appointment_version' => $appointmentVersion,
                'rule_id' => $ruleId,
            ],
            [
                'tenant_id' => $tenantId,
                'scheduled_for' => $scheduledFor,
                'status' => 'scheduled',
                'metadata' => $metadata,
            ]
        );
    }

    /**
     * Invalidate all scheduled reminder instances for an appointment when rescheduled or cancelled.
     */
    public function invalidateAppointmentReminders(int $appointmentId, ?int $priorToVersion = null): int
    {
        $query = ReminderInstance::where('appointment_id', $appointmentId)
            ->where('status', 'scheduled');

        if ($priorToVersion !== null) {
            $query->where('appointment_version', '<', $priorToVersion);
        }

        return $query->update(['status' => 'invalidated']);
    }

    /**
     * Evaluate and dispatch due reminder instances (runs every 15 minutes).
     */
    public function evaluateDueReminders(): int
    {
        $dueInstances = ReminderInstance::due()->with('tenant')->get();
        $dispatchedCount = 0;

        foreach ($dueInstances as $instance) {
            $this->processDueReminderInstance($instance);
            $dispatchedCount++;
        }

        return $dispatchedCount;
    }

    /**
     * Process a single due reminder instance and create the initial delivery record.
     */
    public function processDueReminderInstance(ReminderInstance $instance): ?NotificationDelivery
    {
        $instance->update(['status' => 'executing']);

        $tenant = $instance->tenant;
        $metadata = $instance->metadata ?? [];
        $recipientReference = $metadata['recipient_phone'] ?? $metadata['recipient_email'] ?? 'unknown_recipient';

        // 1. Select the first entitled channel in the cascade
        $selectedChannel = $this->resolveFirstEntitledChannel($tenant);
        if (! $selectedChannel) {
            $instance->update(['status' => 'completed']);
            Log::info("No entitled communication channels available for tenant {$instance->tenant_id}");

            return null;
        }

        // Pre-check 1: Consent check before delivery record creation (Section 1B, 6A)
        $patientId = (int) ($metadata['patient_id'] ?? $instance->appointment_id ?? 0);
        if ($patientId > 0) {
            $this->consentService->assertConsentGranted((int) $instance->tenant_id, $patientId, $selectedChannel);
        }

        // 2. Generate cryptographically signed single-use action tokens (Confirm / Reschedule)
        $confirmToken = $this->actionTokenService->generateToken(
            (int) $instance->tenant_id,
            (int) $instance->appointment_id,
            (int) $instance->appointment_version,
            'confirm'
        );

        $rescheduleToken = $this->actionTokenService->generateToken(
            (int) $instance->tenant_id,
            (int) $instance->appointment_id,
            (int) $instance->appointment_version,
            'reschedule'
        );

        // 3. Create initial NotificationDelivery record with unique idempotency key
        $idempotencyKey = hash('sha256', "reminder:{$instance->id}:v{$instance->appointment_version}:{$selectedChannel}:0");

        return NotificationDelivery::firstOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
                'tenant_id' => $instance->tenant_id,
                'reminder_instance_id' => $instance->id,
                'channel' => $selectedChannel,
                'recipient_reference' => $recipientReference,
                'status' => 'pending',
                'attempt_count' => 0,
                'last_error' => null,
            ]
        );
    }

    /**
     * Handle delivery outcome and enforce channel fallback semantics:
     * - Retryable failures retry on the SAME channel.
     * - Terminal failure or retry exhaustion triggers the NEXT fallback channel.
     */
    public function handleDeliveryResult(
        NotificationDelivery $delivery,
        bool $success,
        ?string $errorMessage = null,
        bool $terminal = false
    ): ?NotificationDelivery {
        if ($success) {
            $delivery->markSent();

            // Check if all deliveries for reminder instance are complete
            if ($delivery->reminder_instance_id) {
                ReminderInstance::where('id', $delivery->reminder_instance_id)
                    ->update(['status' => 'completed']);
            }

            return null;
        }

        // Failure handling
        $maxAttempts = 3;
        $delivery->increment('attempt_count');

        if (! $terminal && $delivery->attempt_count < $maxAttempts) {
            // Temporary retryable failure: Retry on the SAME channel with exponential backoff
            $backoff = 60 * (int) pow(2, $delivery->attempt_count);
            $delivery->markFailedRetryable($errorMessage ?? 'Transient delivery error', $backoff);

            return null;
        }

        // Terminal failure or retry exhaustion: Mark failed_terminal
        $delivery->markFailedTerminal($errorMessage ?? 'Max retries exhausted or terminal provider failure');

        // Evaluate Fallback Channel
        return $this->triggerChannelFallback($delivery);
    }

    /**
     * Fallback to the next channel in the sequence upon terminal failure.
     */
    public function triggerChannelFallback(NotificationDelivery $failedDelivery): ?NotificationDelivery
    {
        if (! $failedDelivery->reminder_instance_id) {
            return null;
        }

        $reminderInstance = ReminderInstance::with('tenant')->find($failedDelivery->reminder_instance_id);
        if (! $reminderInstance || $reminderInstance->status === 'cancelled' || $reminderInstance->status === 'invalidated') {
            return null;
        }

        $currentChannel = $failedDelivery->channel;
        $currentIndex = array_search($currentChannel, self::CHANNEL_CASCADE, true);

        if ($currentIndex === false) {
            return null;
        }

        // Find the next channel in cascade that is entitled
        $tenant = $reminderInstance->tenant;
        $nextChannel = null;

        for ($i = $currentIndex + 1; $i < count(self::CHANNEL_CASCADE); $i++) {
            $candidateChannel = self::CHANNEL_CASCADE[$i];
            if ($this->isChannelEntitled($tenant, $candidateChannel)) {
                $nextChannel = $candidateChannel;
                break;
            }
        }

        if (! $nextChannel) {
            Log::warning("Channel cascade exhausted for reminder_instance {$reminderInstance->id}");

            return null;
        }

        // Create a distinct notification_deliveries record for the fallback channel
        $fallbackKey = hash('sha256', "reminder:{$reminderInstance->id}:v{$reminderInstance->appointment_version}:{$nextChannel}:fallback");

        return NotificationDelivery::create([
            'tenant_id' => $reminderInstance->tenant_id,
            'reminder_instance_id' => $reminderInstance->id,
            'channel' => $nextChannel,
            'recipient_reference' => $failedDelivery->recipient_reference,
            'idempotency_key' => $fallbackKey,
            'status' => 'pending',
            'attempt_count' => 0,
            'last_error' => null,
        ]);
    }

    /**
     * Check if a channel is entitled for the tenant using CapabilityResolver.
     * Enforces Capability checks, strictly prohibiting hardcoded plan names.
     */
    public function isChannelEntitled(?Tenant $tenant, string $channel): bool
    {
        if (! $tenant) {
            return false;
        }

        if (! (bool) config("notifications.external_drivers.channels.{$channel}", false)) {
            return false;
        }

        // Retrieve an administrative user of the tenant for capability evaluation
        $adminUser = User::whereHas('tenantMemberships', function ($q) use ($tenant) {
            $q->where('tenant_id', $tenant->id)
                ->whereIn('role', ['admin', 'org_owner'])
                ->where('status', 'active');
        })->first();

        if (! $adminUser) {
            return false;
        }

        $tenantCtx = TenantContext::fromMembership(
            $tenant,
            $adminUser,
            $adminUser->getActiveTenantMembership((int) $tenant->id)
        );

        $capability = "reminders.{$channel}";

        return $this->capabilityResolver->can($adminUser, $capability, $tenantCtx);
    }

    private function resolveFirstEntitledChannel(?Tenant $tenant): ?string
    {
        foreach (self::CHANNEL_CASCADE as $channel) {
            if ($this->isChannelEntitled($tenant, $channel)) {
                return $channel;
            }
        }

        return null;
    }
}
