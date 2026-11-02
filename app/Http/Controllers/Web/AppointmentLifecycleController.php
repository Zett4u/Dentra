<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Http\Controllers\Controller;
use App\Http\Requests\CancelAppointmentRequest;
use App\Http\Requests\ConfirmAppointmentRequest;
use App\Http\Requests\MarkNoShowRequest;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\BranchMembership;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AppointmentLifecycleController extends Controller
{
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

        if (! in_array($user->role, ['staff', 'admin', 'doctor', 'org_owner'], true)) {
            abort(403, 'UNAUTHORIZED_ROLE');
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

        $appointment = Appointment::where('tenant_id', $tenantId)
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

        if ($appointment->status === 'cancelled') {
            return response()->json([
                'success' => false,
                'error' => 'APPOINTMENT_CANCELLED',
                'message' => 'Cannot resend confirmation for a cancelled appointment.',
            ], 422);
        }

        // Cooldown check (60 seconds)
        $latestToken = AppointmentToken::where('appointment_id', $appointment->id)
            ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
            ->latest('created_at')
            ->first();

        if ($latestToken && $latestToken->created_at->diffInSeconds(now()) < 60) {
            $remaining = 60 - $latestToken->created_at->diffInSeconds(now());

            return response()->json([
                'success' => false,
                'error' => 'RESEND_COOLDOWN_ACTIVE',
                'message' => "Please wait {$remaining} seconds before resending another confirmation email.",
                'retry_after' => $remaining,
            ], 429);
        }

        $tokenData = $tokenService->createConfirmationToken($appointment, $user->id);
        SendAppointmentConfirmationEmailJob::dispatch(
            (int) $appointment->id,
            (int) $tokenData['token_id'],
            (string) $tokenData['raw_token'],
            $tenantId
        );

        return response()->json([
            'success' => true,
            'message' => 'Confirmation email queued successfully.',
            'cooldown_seconds' => 60,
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

        $dentistName = $dentist
            ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
            : 'Assigned Dentist';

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
