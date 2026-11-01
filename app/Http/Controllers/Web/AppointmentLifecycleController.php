<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Http\Controllers\Controller;
use App\Http\Requests\CancelAppointmentRequest;
use App\Http\Requests\ConfirmAppointmentRequest;
use App\Http\Requests\MarkNoShowRequest;
use App\Models\Appointment;
use Illuminate\Http\JsonResponse;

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
