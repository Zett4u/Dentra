<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\AppointmentToken;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class PatientAppointmentConfirmationController extends Controller
{
    /**
     * Public patient confirmation landing page (Zero PHI exposure).
     */
    public function show(Request $request, AppointmentTokenService $tokenService): Response
    {
        $rawToken = (string) $request->query('token', '');
        $validation = $tokenService->validateConfirmationToken($rawToken);

        if (! $validation['valid']) {
            $tokenObj = $validation['token'] ?? null;
            $tenant = $tokenObj?->tenant ?? ($tokenObj?->tenant_id ? Tenant::find($tokenObj->tenant_id) : null);
            $identity = $tenant ? app(\App\Domains\Notification\Services\ClinicEmailIdentityResolver::class)->resolve($tenant) : null;
            $clinicName = $identity?->clinicName ?? 'Dental Clinic';

            return Inertia::render('Appointments/PatientConfirmation', [
                'viewState' => 'notice',
                'status' => $validation['error'] ?? 'INVALID',
                'message' => $validation['message'],
                'clinicName' => $clinicName,
                'clinicLogoUrl' => $identity?->logoUrl,
                'appointment' => null,
            ]);
        }

        /** @var AppointmentToken $token */
        $token = $validation['token'];
        /** @var Appointment $appointment */
        $appointment = $validation['appointment'];

        $dentist = $appointment->dentist;
        $doctorName = User::formatDoctorName($dentist, 'Attending Dentist');

        $identity = app(\App\Domains\Notification\Services\ClinicEmailIdentityResolver::class)
            ->resolve($appointment->tenant, $appointment->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? ($appointment->branch?->name ?: 'Makati Flagship Branch');
        $branchAddress = $identity->clinicAddress ?? ($appointment->branch?->address ?: '123 Ayala Ave, Makati City');

        if ($appointment->scheduling_type === 'open_time') {
            $dateLabel = $appointment->appointment_day?->format('l, F j, Y') . ' • Open Time (Visit Anytime)';
        } elseif ($appointment->scheduled_start_at && $appointment->scheduled_end_at) {
            $start = Carbon::parse($appointment->scheduled_start_at);
            $end = Carbon::parse($appointment->scheduled_end_at);
            $dateLabel = $start->format('l, F j, Y') . ' • ' . $start->format('g:i A') . ' - ' . $end->format('g:i A');
        } else {
            $dateLabel = $appointment->appointment_day?->format('l, F j, Y') ?? 'Scheduled Date';
        }

        return Inertia::render('Appointments/PatientConfirmation', [
            'viewState' => 'confirm',
            'status' => 'ACTIVE',
            'message' => 'Please confirm your appointment details below.',
            'clinicName' => $clinicName,
            'clinicLogoUrl' => $identity->logoUrl,
            'appointment' => [
                'id' => $appointment->id,
                'patientFirstName' => $appointment->patient?->first_name ?? 'Valued Patient',
                'doctorName' => $doctorName,
                'clinicName' => $clinicName,
                'branchName' => $branchName,
                'branchAddress' => $branchAddress,
                'dateLabel' => $dateLabel,
                'purpose' => $appointment->purpose ?: 'Dental Consultation & Assessment',
                'schedulingType' => $appointment->scheduling_type,
                'rawToken' => $rawToken,
                'canReschedule' => in_array((string) $appointment->status, config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']), true),
                'expiresAt' => $token->expires_at?->toIso8601String(),
                'googleCalendarUrl' => $this->buildGoogleCalendarUrl($appointment),
            ],
        ]);
    }

    /**
     * Submit confirmation from public page (Replay-safe and idempotent).
     */
    public function confirm(
        Request $request,
        AppointmentTokenService $tokenService,
        CalendarChangePublisher $changePublisher,
        SecurityAuditService $auditService
    ): JsonResponse {
        $rawToken = (string) $request->input('token', '');
        if ($rawToken === '') {
            return response()->json([
                'success' => false,
                'error' => 'TOKEN_REQUIRED',
                'message' => 'A valid confirmation token is required.',
            ], 400);
        }

        $tokenHash = hash('sha256', $rawToken);

        return DB::transaction(function () use (
            $tokenHash,
            $tokenService,
            $changePublisher,
            $auditService
        ) {
            // Lock token row
            $token = AppointmentToken::where('token_hash', $tokenHash)
                ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
                ->lockForUpdate()
                ->first();

            if (! $token) {
                return response()->json([
                    'success' => false,
                    'error' => 'TOKEN_NOT_FOUND',
                    'message' => 'This confirmation link is invalid or no longer available.',
                ], 404);
            }

            $tenant = Tenant::find($token->tenant_id);
            if (! $tenant) {
                return response()->json([
                    'success' => false,
                    'error' => 'APPOINTMENT_NOT_FOUND',
                    'message' => 'The associated clinic tenant could not be located.',
                ], 404);
            }

            $prevContext = TenantContext::current();
            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: (string) $tenant->slug,
                tenantName: (string) $tenant->name,
                status: (string) $tenant->status,
                userId: 0,
                role: 'guest',
                timezone: $tenant->timezone ?? 'Asia/Manila',
                currency: $tenant->currency ?? 'PHP',
                tenant: $tenant,
            ));

            try {
                // Replay-safe idempotency: if token is already used, return success
                if ($token->isUsed()) {
                    $appointment = Appointment::with(['dentist', 'branch', 'tenant'])
                        ->where('tenant_id', $token->tenant_id)
                        ->find($token->appointment_id);

                    return response()->json([
                        'success' => true,
                        'already_confirmed' => true,
                        'message' => 'Your appointment has already been confirmed.',
                        'appointment' => [
                            'id' => $appointment?->id,
                            'status' => 'confirmed',
                        ],
                        'google_calendar_url' => $appointment ? $this->buildGoogleCalendarUrl($appointment) : null,
                    ]);
                }

                if ($token->isRevoked()) {
                    return response()->json([
                        'success' => false,
                        'error' => 'TOKEN_REVOKED',
                        'message' => 'This confirmation link is no longer available as the appointment was rescheduled.',
                    ], 410);
                }

                if ($token->isExpired()) {
                    return response()->json([
                        'success' => false,
                        'error' => 'TOKEN_EXPIRED',
                        'message' => 'This confirmation link has expired. Please contact the clinic front desk.',
                    ], 410);
                }

                // Lock appointment row
                /** @var Appointment $appointment */
                $appointment = Appointment::with(['dentist', 'branch', 'tenant'])
                    ->where('tenant_id', $token->tenant_id)
                    ->where('id', $token->appointment_id)
                    ->lockForUpdate()
                    ->first();

                if (! $appointment) {
                    return response()->json([
                        'success' => false,
                        'error' => 'APPOINTMENT_NOT_FOUND',
                        'message' => 'The associated appointment could not be located.',
                    ], 404);
                }

                if ($appointment->status === 'cancelled') {
                    return response()->json([
                        'success' => false,
                        'error' => 'APPOINTMENT_CANCELLED',
                        'message' => 'This appointment has been cancelled.',
                    ], 422);
                }

                if (! in_array($appointment->status, [
                    AppointmentLifecycleService::STATUS_PENDING_CONFIRMATION,
                    AppointmentLifecycleService::STATUS_CONFIRMED,
                    AppointmentLifecycleService::STATUS_NEEDS_RESCHEDULE,
                ], true)) {
                    return response()->json([
                        'success' => false,
                        'error' => 'APPOINTMENT_INVALID_STATE',
                        'message' => "Appointments with status '{$appointment->status}' cannot be confirmed online.",
                    ], 422);
                }

                $branchTimezone = $appointment->branch?->getTimezone()
                    ?? $appointment->tenant?->timezone
                    ?? 'Asia/Manila';

                if ($appointment->scheduled_start_at) {
                    $rawStart = $appointment->getRawOriginal('scheduled_start_at');
                    $scheduledStartInBranchTz = is_string($rawStart) && $rawStart !== ''
                        ? CarbonImmutable::parse($rawStart, $branchTimezone)
                        : CarbonImmutable::parse($appointment->scheduled_start_at->format('Y-m-d H:i:s'), $branchTimezone);

                    if ($scheduledStartInBranchTz->isPast()) {
                        return response()->json([
                            'success' => false,
                            'error' => 'APPOINTMENT_ALREADY_STARTED',
                            'message' => 'This appointment has already passed its scheduled start time and can no longer be confirmed online.',
                        ], 410);
                    }
                } else {
                    $apptDayStr = $appointment->appointment_day instanceof \DateTimeInterface
                        ? $appointment->appointment_day->format('Y-m-d')
                        : (string) $appointment->appointment_day;
                    $todayInBranchTz = CarbonImmutable::now($branchTimezone)->toDateString();
                    if ($apptDayStr !== '' && $apptDayStr < $todayInBranchTz) {
                        return response()->json([
                            'success' => false,
                            'error' => 'APPOINTMENT_ALREADY_PASSED',
                            'message' => 'This appointment date has already passed and can no longer be confirmed online.',
                        ], 410);
                    }
                }

                $fromRevision = (int) $appointment->revision;
                $fromStatus = (string) $appointment->status;
                $newRevision = $fromRevision + 1;

                // Mark token as used
                $token->update(['used_at' => CarbonImmutable::now()]);

                // Transition appointment to confirmed
                $appointment->update([
                    'status' => AppointmentLifecycleService::STATUS_CONFIRMED,
                    'revision' => $newRevision,
                ]);

                $actorUserId = $token->created_by
                    ?? $appointment->booked_by_user_id
                    ?? $appointment->dentist_user_id
                    ?? DB::table('appointments')->where('id', $token->appointment_id)->value('dentist_user_id')
                    ?? DB::table('appointments')->where('id', $token->appointment_id)->value('booked_by_user_id')
                    ?? DB::table('users')->where('status', 'active')->value('id');

                // Record status history
                AppointmentStatusHistory::create([
                    'tenant_id' => $appointment->tenant_id,
                    'branch_id' => $appointment->branch_id,
                    'appointment_id' => $appointment->id,
                    'from_status' => $fromStatus,
                    'to_status' => AppointmentLifecycleService::STATUS_CONFIRMED,
                    'actor_user_id' => $actorUserId,
                    'revision' => $newRevision,
                    'reason_code' => 'patient_confirmed',
                    'notes' => 'Confirmed by patient via secure token link',
                ]);

                // Record security audit event
                $auditService->logSecurityEvent(
                    actorType: 'patient',
                    actorId: $appointment->patient_id,
                    action: 'appointment.confirmed_by_patient',
                    tenantId: $appointment->tenant_id,
                    resourceType: 'appointment',
                    resourceId: $appointment->id,
                    context: [
                        'appointment_id' => $appointment->id,
                        'token_id' => $token->id,
                        'from_status' => $fromStatus,
                        'to_status' => 'confirmed',
                        'revision' => $newRevision,
                    ]
                );

                // Record calendar outbox change event
                $dayStr = $appointment->appointment_day?->format('Y-m-d')
                    ?? substr((string) $appointment->scheduled_start_at, 0, 10);

                $changePublisher->record(
                    (int) $appointment->tenant_id,
                    (int) $appointment->branch_id,
                    CalendarChangePublisher::CONFIRMED,
                    (int) $appointment->id,
                    $newRevision,
                    $dayStr,
                    $dayStr,
                    (int) $appointment->dentist_user_id
                );

                app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                    ->dispatchAppointmentEvent($appointment->fresh(['patient', 'dentist', 'branch']), 'appointment.confirmed');

                $dentist = $appointment->dentist;
                $doctorName = User::formatDoctorName($dentist, 'Attending Dentist');
                $rescheduleUrl = in_array((string) $appointment->status, config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']), true)
                    ? ($tokenService->createRescheduleToken($appointment, null)['reschedule_url'] ?? null)
                    : null;

                return response()->json([
                    'success' => true,
                    'already_confirmed' => false,
                    'message' => 'Your appointment has been successfully confirmed.',
                    'appointment' => [
                        'id' => $appointment->id,
                        'status' => 'confirmed',
                        'doctor_name' => $doctorName,
                    ],
                    'google_calendar_url' => $this->buildGoogleCalendarUrl($appointment),
                    'reschedule_url' => $rescheduleUrl,
                ]);
            } finally {
                if ($prevContext !== null) {
                    TenantContext::set($prevContext);
                } else {
                    TenantContext::clear();
                }
            }
        });
    }

    private function buildGoogleCalendarUrl(Appointment $appointment): string
    {
        $clinicName = $appointment->tenant?->name ?? 'Dental Clinic';
        $branchName = $appointment->branch?->name ?? 'Main Clinic';
        $branchTimezone = $appointment->branch?->getTimezone()
            ?? $appointment->tenant?->timezone
            ?? 'Asia/Manila';
        $title = rawurlencode("Dental Appointment - {$clinicName}");
        $details = rawurlencode("Dental visit at {$clinicName} ({$branchName}).\n\nAttending: " . User::formatDoctorName($appointment->dentist, 'Attending Dentist') . "\nPurpose: " . ($appointment->purpose ?: 'Dental Consultation & Assessment'));
        $location = rawurlencode($branchName . ', ' . ($appointment->branch?->address ?? 'Dental Clinic'));

        if ($appointment->scheduled_start_at && $appointment->scheduled_end_at) {
            $rawStart = $appointment->getRawOriginal('scheduled_start_at');
            $rawEnd = $appointment->getRawOriginal('scheduled_end_at');
            $start = Carbon::parse(
                is_string($rawStart) && $rawStart !== '' ? $rawStart : $appointment->scheduled_start_at->format('Y-m-d H:i:s'),
                $branchTimezone
            )->utc()->format('Ymd\THis\Z');
            $end = Carbon::parse(
                is_string($rawEnd) && $rawEnd !== '' ? $rawEnd : $appointment->scheduled_end_at->format('Y-m-d H:i:s'),
                $branchTimezone
            )->utc()->format('Ymd\THis\Z');
            $dates = "{$start}/{$end}";
        } else {
            $day = $appointment->appointment_day?->format('Ymd') ?? CarbonImmutable::now($branchTimezone)->format('Ymd');
            $dates = "{$day}/{$day}";
        }

        return "https://calendar.google.com/calendar/render?action=TEMPLATE&text={$title}&dates={$dates}&details={$details}&location={$location}";
    }

    /**
     * Issue a reschedule session URL on explicit patient click from the confirmation page.
     * Keeps GET /confirm-appointment strictly read-only for email security scanners.
     */
    public function startReschedule(Request $request, AppointmentTokenService $tokenService): JsonResponse
    {
        $rawToken = trim((string) $request->input('token', ''));
        if ($rawToken === '') {
            return response()->json([
                'success' => false,
                'error' => 'TOKEN_REQUIRED',
                'message' => 'A valid confirmation token is required.',
            ], 400);
        }

        $tokenHash = hash('sha256', $rawToken);
        $token = AppointmentToken::with('tenant')
            ->where('token_hash', $tokenHash)
            ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
            ->first();

        if (! $token) {
            return response()->json([
                'success' => false,
                'error' => 'TOKEN_NOT_FOUND',
                'message' => 'This appointment link is invalid or no longer available.',
            ], 404);
        }

        if ($token->isRevoked()) {
            return response()->json([
                'success' => false,
                'error' => 'TOKEN_REVOKED',
                'message' => 'This appointment link is no longer active because the schedule was updated.',
            ], 410);
        }

        if ($token->isExpired()) {
            return response()->json([
                'success' => false,
                'error' => 'TOKEN_EXPIRED',
                'message' => 'This appointment link has expired. Please contact the clinic front desk.',
            ], 410);
        }

        $tenant = $token->tenant;
        if (! $tenant) {
            return response()->json([
                'success' => false,
                'error' => 'TENANT_NOT_FOUND',
                'message' => 'Clinic record could not be located.',
            ], 404);
        }

        $prevContext = TenantContext::current();
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: 0,
            role: 'guest',
            timezone: $tenant->timezone ?? 'Asia/Manila',
            currency: $tenant->currency ?? 'PHP',
            tenant: $tenant,
        ));

        try {
            $appointment = Appointment::with(['branch', 'tenant'])
                ->where('tenant_id', $token->tenant_id)
                ->where('branch_id', $token->branch_id)
                ->where('id', $token->appointment_id)
                ->first();

            if (! $appointment) {
                return response()->json([
                    'success' => false,
                    'error' => 'APPOINTMENT_NOT_FOUND',
                    'message' => 'The associated appointment could not be located.',
                ], 404);
            }

            $reschedulable = config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']);
            if (! in_array((string) $appointment->status, $reschedulable, true)) {
                return response()->json([
                    'success' => false,
                    'error' => 'APPOINTMENT_INVALID_STATE',
                    'message' => 'This appointment can no longer be rescheduled online.',
                ], 422);
            }

            $branchTz = $tokenService->resolveBranchTimezone($appointment);
            if ($appointment->scheduling_type === 'open_time') {
                $dayStr = $appointment->appointment_day instanceof \DateTimeInterface
                    ? $appointment->appointment_day->format('Y-m-d')
                    : substr((string) $appointment->appointment_day, 0, 10);
                if ($dayStr !== '' && CarbonImmutable::parse($dayStr, $branchTz)->endOfDay()->isPast()) {
                    return response()->json([
                        'success' => false,
                        'error' => 'APPOINTMENT_ALREADY_STARTED',
                        'message' => 'This appointment date has already passed and can no longer be rescheduled online.',
                    ], 410);
                }
            } else {
                $startInTz = $tokenService->resolveAppointmentStartInTimezone($appointment, $branchTz);
                if ($appointment->scheduled_start_at && $startInTz !== null && $startInTz->isPast()) {
                    return response()->json([
                        'success' => false,
                        'error' => 'APPOINTMENT_ALREADY_STARTED',
                        'message' => 'This appointment has already passed its scheduled start time.',
                    ], 410);
                }

                if ($startInTz !== null) {
                    $cutoffMinutes = $tokenService->resolveRescheduleCutoffMinutes($appointment);
                    if ($cutoffMinutes > 0 && CarbonImmutable::now($branchTz)->greaterThanOrEqualTo($startInTz->subMinutes($cutoffMinutes))) {
                        return response()->json([
                            'success' => false,
                            'error' => 'RESCHEDULE_CUTOFF_PASSED',
                            'message' => 'The online reschedule window for this appointment has closed. Please contact the clinic front desk.',
                        ], 422);
                    }
                }
            }

            $rescheduleData = $tokenService->createRescheduleToken($appointment, null);

            return response()->json([
                'success' => true,
                'reschedule_url' => $rescheduleData['reschedule_url'],
            ]);
        } finally {
            if ($prevContext !== null) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }
    }
}
