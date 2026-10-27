<?php

namespace App\Domains\Reminder\Contracts;

use App\Models\NotificationDelivery;
use App\Models\ReminderInstance;
use Carbon\CarbonInterface;

interface ReminderEngineInterface
{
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
    ): ReminderInstance;

    /**
     * Invalidate all scheduled reminder instances for an appointment when rescheduled or cancelled.
     */
    public function invalidateAppointmentReminders(int $appointmentId, ?int $priorToVersion = null): int;

    /**
     * Evaluate and dispatch due reminder instances (runs every 15 minutes).
     */
    public function evaluateDueReminders(): int;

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
    ): ?NotificationDelivery;
}
