<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\ReviewPatientRescheduleRequestAction;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\CancelAppointmentRequest;
use App\Http\Requests\ConfirmAppointmentRequest;
use App\Http\Requests\MarkNoShowRequest;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\BranchMembership;
use App\Models\NotificationDelivery;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AppointmentLifecycleController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly TransactionalEmailService $emailService
    ) {}

    /**
     * Confirm a pending or eligible appointment.
     */
    public function confirm(
        ConfirmAppointmentRequest $request,
        string $id,
        AppointmentLifecycleService $service
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $appointmentId = (int) $id;
        $validated = $request->validated();

        $appointment = $service->confirm(
            $appointmentId,
            $request->user(),
            $tenantContext,
            $branchContext,
            (int) $validated['expected_revision'],
            $validated['notes'] ?? null,
            $validated['idempotency_key'] ?? null
        );

        return $this->formatResponse($appointment, 'Appointment confirmed successfully.');
    }

    /**
     * Cancel an appointment with a structured reason code.
     */
    public function cancel(
        CancelAppointmentRequest $request,
        string $id,
        AppointmentLifecycleService $service
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $appointmentId = (int) $id;
        $validated = $request->validated();

        $appointment = $service->cancel(
            $appointmentId,
            (string) $validated['cancellation_reason'],
            $request->user(),
            $tenantContext,
            $branchContext,
            (int) $validated['expected_revision'],
            $validated['notes'] ?? null,
            $validated['idempotency_key'] ?? null
        );

        return $this->formatResponse($appointment, 'Appointment cancelled successfully.');
    }

    /**
     * Mark a past scheduled appointment as No-Show.
     */
    public function markNoShow(
        MarkNoShowRequest $request,
        string $id,
        AppointmentLifecycleService $service
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $appointmentId = (int) $id;
        $validated = $request->validated();

        $appointment = $service->markNoShow(
            $appointmentId,
            $request->user(),
            $tenantContext,
            $branchContext,
            (int) $validated['expected_revision'],
            $validated['notes'] ?? null,
            $validated['idempotency_key'] ?? null
        );

        return $this->formatResponse($appointment, 'Appointment marked as no-show successfully.');
    }

    /**
     * Resend an appointment confirmation email to the patient with a fresh secure token.
     */
    public function resendConfirmation(
        Request $request,
        string $id,
        AppointmentTokenService $tokenService
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Your subscription is in Read-Only mode. Confirmation emails cannot be sent.',
            ], 403);
        }

        $actorRole = $tenantContext->getRole() ?: $user->role;
        if (! in_array($actorRole, ['staff', 'admin', 'branch_admin', 'doctor', 'org_owner'], true)) {
            abort(403, 'UNAUTHORIZED_ROLE');
        }

        $canResend = $this->capabilityResolver->can($user, 'appointments.manage_status', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'reminders.manage', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'reminders.email', $tenantContext, $branchContext);

        if (! $canResend) {
            abort(403, 'UNAUTHORIZED_CAPABILITY');
        }

        if (! $branchContext->isOrgAdminBypass()) {
            $membership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->first();

            if (! $membership) {
                abort(403, 'ACTOR_BRANCH_MISMATCH');
            }
        }

        $appointment = Appointment::with('patient')
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->find((int) $id);

        if (! $appointment) {
            abort(404, 'APPOINTMENT_NOT_FOUND');
        }

        if ($appointment->status === 'confirmed') {
            return response()->json([
                'success' => false,
                'error' => 'APPOINTMENT_ALREADY_CONFIRMED',
                'message' => 'This appointment is already confirmed.',
            ], 422);
        }

        if (in_array($appointment->status, ['cancelled', 'no_show', 'completed'], true)) {
            return response()->json([
                'success' => false,
                'error' => 'APPOINTMENT_NOT_ELIGIBLE',
                'message' => 'Cannot resend confirmation for a closed or cancelled appointment.',
            ], 422);
        }

        // Cooldown check (60 seconds), bypassed when the latest confirmation delivery failed
        $latestToken = AppointmentToken::where('appointment_id', $appointment->id)
            ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
            ->latest('created_at')
            ->first();

        $latestConfDelivery = NotificationDelivery::where('tenant_id', $tenantId)
            ->where('resource_type', 'appointment')
            ->where('resource_id', $appointment->id)
            ->where('event_type', 'appointment.confirmation_requested')
            ->latest('id')
            ->first();

        $lastConfFailed = $latestConfDelivery
            && in_array($latestConfDelivery->status, ['failed_terminal', 'failed_retryable'], true);

        if ($latestToken && ! $lastConfFailed && $latestToken->created_at->diffInSeconds(now()) < 60) {
            $remaining = 60 - $latestToken->created_at->diffInSeconds(now());

            return response()->json([
                'success' => false,
                'error' => 'RESEND_COOLDOWN_ACTIVE',
                'message' => "Please wait {$remaining} seconds before resending another confirmation email.",
                'retry_after' => $remaining,
            ], 429);
        }

        if (! $this->emailService->resolvePatientEmail($appointment->patient)) {
            return response()->json([
                'success' => false,
                'error' => 'MISSING_PATIENT_EMAIL',
                'message' => 'This patient does not have a valid email address on file.',
            ], 422);
        }

        $tokenData = $tokenService->createConfirmationToken($appointment, $user->id);
        $delivery = $this->emailService->createAppointmentConfirmationDelivery(
            $appointment,
            (int) $tokenData['token_id'],
            $user->id
        );
        SendAppointmentConfirmationEmailJob::dispatch(
            (int) $appointment->id,
            (int) $tokenData['token_id'],
            (string) $tokenData['raw_token'],
            $tenantId,
            (int) $delivery->id
        );

        return response()->json([
            'success' => true,
            'message' => 'Confirmation email queued successfully.',
            'delivery_id' => (int) $delivery->id,
            'delivery_status' => $delivery->delivery_outcome ?? $delivery->status,
            'cooldown_seconds' => 60,
        ]);
    }

    /**
     * Send an appointment reminder (or confirmation link reminder when pending confirmation).
     */
    public function sendReminder(
        Request $request,
        string $id,
        AppointmentTokenService $tokenService
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Your subscription is in Read-Only mode. Appointment reminders cannot be sent.',
            ], 403);
        }

        $actorRole = $tenantContext->getRole() ?: $user->role;
        if (! in_array($actorRole, ['staff', 'admin', 'branch_admin', 'doctor', 'org_owner'], true)) {
            abort(403, 'UNAUTHORIZED_ROLE');
        }

        $canRemind = $this->capabilityResolver->can($user, 'reminders.email', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'reminders.manage', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.manage_status', $tenantContext, $branchContext);

        if (! $canRemind) {
            abort(403, 'UNAUTHORIZED_REMINDER_CAPABILITY');
        }

        if (! $branchContext->isOrgAdminBypass()) {
            $membership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->first();

            if (! $membership) {
                abort(403, 'ACTOR_BRANCH_MISMATCH');
            }
        }

        $appointment = Appointment::with(['patient', 'dentist', 'tenant', 'branch'])
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->find((int) $id);

        if (! $appointment) {
            abort(404, 'APPOINTMENT_NOT_FOUND');
        }

        if (in_array($appointment->status, ['cancelled', 'no_show', 'completed'], true)) {
            return response()->json([
                'success' => false,
                'error' => 'APPOINTMENT_NOT_REMINDABLE',
                'message' => 'Cannot send a reminder for a cancelled, no-show, or completed appointment.',
            ], 422);
        }

        // Cooldown check (60 seconds), scoped cleanly to the matching lifecycle action
        $latestToken = $appointment->status === 'pending_confirmation'
            ? AppointmentToken::where('appointment_id', $appointment->id)
                ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
                ->latest('created_at')
                ->first()
            : null;

        $cooldownEventTypes = $appointment->status === 'pending_confirmation'
            ? ['appointment.confirmation_requested']
            : ['appointment.reminder'];

        $latestDelivery = NotificationDelivery::where('tenant_id', $tenantId)
            ->where('resource_type', 'appointment')
            ->where('resource_id', $appointment->id)
            ->whereIn('event_type', $cooldownEventTypes)
            ->whereNotIn('status', ['failed_terminal', 'failed_retryable'])
            ->latest('created_at')
            ->first();

        $latestConfDelivery = $appointment->status === 'pending_confirmation'
            ? NotificationDelivery::where('tenant_id', $tenantId)
                ->where('resource_type', 'appointment')
                ->where('resource_id', $appointment->id)
                ->where('event_type', 'appointment.confirmation_requested')
                ->latest('id')
                ->first()
            : null;
        $lastConfFailed = $latestConfDelivery
            && in_array($latestConfDelivery->status, ['failed_terminal', 'failed_retryable'], true);

        $latestTimestamp = null;
        if ($latestToken?->created_at && ! $lastConfFailed) {
            $latestTimestamp = $latestToken->created_at;
        }
        if ($latestDelivery?->created_at && (! $latestTimestamp || $latestDelivery->created_at->greaterThan($latestTimestamp))) {
            $latestTimestamp = $latestDelivery->created_at;
        }

        if ($latestTimestamp && $latestTimestamp->diffInSeconds(now()) < 60) {
            $remaining = max(1, (int) ceil(60 - $latestTimestamp->diffInSeconds(now())));

            return response()->json([
                'success' => false,
                'error' => 'REMINDER_COOLDOWN_ACTIVE',
                'message' => "Please wait {$remaining} seconds before sending another reminder email.",
                'retry_after' => $remaining,
            ], 429);
        }

        if (! $this->emailService->resolvePatientEmail($appointment->patient)) {
            $this->emailService->dispatchAppointmentEmail($appointment, 'appointment.reminder', $user->id);

            return response()->json([
                'success' => false,
                'error' => 'MISSING_PATIENT_EMAIL',
                'message' => 'This patient does not have a valid email address on file.',
            ], 422);
        }

        if ($appointment->status === 'pending_confirmation') {
            $tokenData = $tokenService->createConfirmationToken($appointment, $user->id);
            $delivery = $this->emailService->dispatchAppointmentEmail(
                $appointment,
                'appointment.confirmation_requested',
                $user->id,
                $tokenData['confirmation_url']
            );

            return response()->json([
                'success' => true,
                'message' => 'Confirmation reminder email queued successfully.',
                'event_type' => 'appointment.confirmation_requested',
                'delivery_id' => $delivery?->id,
                'delivery_status' => $delivery ? ($delivery->delivery_outcome ?? $delivery->status) : null,
                'cooldown_seconds' => 60,
            ]);
        }

        $delivery = $this->emailService->dispatchAppointmentEmail(
            $appointment,
            'appointment.reminder',
            $user->id
        );

        return response()->json([
            'success' => true,
            'message' => 'Appointment reminder email queued successfully.',
            'event_type' => 'appointment.reminder',
            'delivery_id' => $delivery?->id,
            'delivery_status' => $delivery ? ($delivery->delivery_outcome ?? $delivery->status) : null,
            'cooldown_seconds' => 60,
        ]);
    }

    /**
     * Clinic-authorized approval of a pending patient date-reschedule request.
     */
    public function approveRescheduleRequest(
        Request $request,
        string $requestId,
        ReviewPatientRescheduleRequestAction $reviewAction
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $validated = $request->validate([
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $reviewAction->approve(
            requestId: (int) $requestId,
            actor: $request->user(),
            tenantContext: $tenantContext,
            branchContext: $branchContext,
            notes: $validated['notes'] ?? null
        );

        return response()->json([
            'success' => true,
            'message' => 'Patient reschedule request approved and appointment updated.',
            'reschedule_request' => [
                'id' => (int) $result['request']->id,
                'status' => (string) $result['request']->status,
                'requested_day' => $result['request']->requested_day?->format('Y-m-d'),
                'reviewed_at' => $result['request']->reviewed_at?->toIso8601String(),
            ],
            'appointment' => [
                'id' => (int) $result['appointment']->id,
                'status' => (string) $result['appointment']->status,
                'revision' => (int) $result['appointment']->revision,
                'appointment_day' => $result['appointment']->appointment_day?->format('Y-m-d'),
                'scheduled_start_at' => $result['appointment']->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $result['appointment']->scheduled_end_at?->format('Y-m-d H:i:s'),
                'duration_minutes' => $result['appointment']->getDurationMinutesResolved(),
                'time_label' => $result['appointment']->formatTimeRangeLabel('Open', 'Queue'),
                'pending_reschedule_request' => null,
            ],
            'appointment_id' => (int) $result['appointment']->id,
            'revision' => (int) $result['appointment']->revision,
        ]);
    }

    /**
     * Clinic-authorized rejection of a pending patient date-reschedule request.
     */
    public function rejectRescheduleRequest(
        Request $request,
        string $requestId,
        ReviewPatientRescheduleRequestAction $reviewAction
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $rejected = $reviewAction->reject(
            requestId: (int) $requestId,
            actor: $request->user(),
            tenantContext: $tenantContext,
            branchContext: $branchContext,
            reason: $validated['reason'] ?? null
        );

        return response()->json([
            'success' => true,
            'message' => 'Reschedule request declined. Original appointment schedule preserved.',
            'reschedule_request' => [
                'id' => (int) $rejected->id,
                'status' => (string) $rejected->status,
                'reviewed_at' => $rejected->reviewed_at?->toIso8601String(),
            ],
            'appointment' => [
                'id' => (int) $rejected->appointment_id,
                'pending_reschedule_request' => null,
            ],
        ]);
    }

    private function formatResponse(Appointment $appointment, string $message): JsonResponse
    {
        $appointment->loadMissing(['patient', 'dentist']);
        $patient = $appointment->patient;
        $dentist = $appointment->dentist;

        $patientName = $patient
            ? trim("{$patient->last_name}, {$patient->first_name}")
            : 'Unknown Patient';

        $dentistName = User::formatDoctorName($dentist, 'Assigned Dentist');

        $isOpenTime = $appointment->scheduling_type === 'open_time';

        return response()->json([
            'success' => true,
            'message' => $message,
            'appointment' => [
                'id' => (int) $appointment->id,
                'patient_id' => (int) $appointment->patient_id,
                'patient_name' => $patientName,
                'patient_chart_number' => $patient?->chart_number,
                'dentist_user_id' => (int) $appointment->dentist_user_id,
                'dentist_name' => $dentistName,
                'scheduling_type' => $appointment->scheduling_type,
                'purpose' => $appointment->purpose,
                'appointment_day' => $appointment->appointment_day?->format('Y-m-d') ?? substr((string) $appointment->scheduled_start_at, 0, 10),
                'scheduled_start_at' => $appointment->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $appointment->scheduled_end_at?->format('Y-m-d H:i:s'),
                'time_label' => $isOpenTime ? 'Open' : ($appointment->scheduled_start_at ? $appointment->scheduled_start_at->format('h:i A') : 'Queue'),
                'status' => $appointment->status,
                'revision' => (int) $appointment->revision,
                'notes' => $appointment->notes,
                'cancelled_at' => $appointment->cancelled_at?->format('Y-m-d H:i:s'),
                'cancellation_reason' => $appointment->cancellation_reason,
            ],
        ]);
    }
}
