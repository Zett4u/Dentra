<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Appointment\Actions\PatientSelfServiceRescheduleAction;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Inertia\Inertia;
use Inertia\Response;

class PatientAppointmentRescheduleController extends Controller
{
    private const IMMUTABLE_REQUEST_FIELDS = [
        'selected_slot',
        'selected_slots',
        'duration_minutes',
        'dentist_user_id',
        'branch_id',
        'scheduled_start_at',
        'scheduled_end_at',
        'purpose',
    ];

    /**
     * Strictly read-only patient self-service reschedule landing page.
     * Safe for email security scanners: never consumes or mutates tokens on GET.
     */
    public function show(
        Request $request,
        AppointmentTokenService $tokenService,
        ClinicEmailIdentityResolver $identityResolver,
        DentistAvailabilityService $availabilityService
    ): Response {
        $rawToken = (string) $request->query('token', '');
        $validation = $tokenService->validateRescheduleToken($rawToken);

        if (! $validation['valid']) {
            $tokenObj = $validation['token'] ?? null;
            $tenant = $tokenObj?->tenant ?? ($tokenObj?->tenant_id ? Tenant::find($tokenObj->tenant_id) : null);
            $branchObj = ($tokenObj && $tokenObj->branch_id && $tenant)
                ? Branch::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('id', $tokenObj->branch_id)
                    ->first()
                : null;
            $identity = $tenant ? $identityResolver->resolve($tenant, $branchObj) : null;

            $pendingSummary = null;
            if ($tokenObj && $tokenObj->appointment_id) {
                $pending = AppointmentRescheduleRequest::withoutGlobalScopes()
                    ->where('appointment_id', (int) $tokenObj->appointment_id)
                    ->where('status', AppointmentRescheduleRequest::STATUS_PENDING)
                    ->latest('id')
                    ->first();

                if ($pending) {
                    $reqDay = $pending->requested_day?->format('Y-m-d');
                    $pendingSummary = [
                        'requestedDay' => $reqDay,
                        'requestedDateLabel' => $pending->requested_day?->format('l, F j, Y') ?? $reqDay,
                        'status' => $pending->status,
                        'statusLabel' => 'Pending Clinic Approval',
                    ];
                }
            }

            return Inertia::render('Appointments/PatientReschedule', [
                'viewState' => 'notice',
                'status' => $validation['error'] ?? 'INVALID',
                'message' => $validation['message'],
                'clinicName' => $identity?->clinicName ?? 'Dental Clinic',
                'clinicLogoUrl' => $identity?->logoUrl,
                'branchName' => $identity?->branchName,
                'clinicPhone' => $identity?->clinicPhone,
                'clinicEmail' => $identity?->replyToEmail,
                'appointment' => null,
                'bounds' => null,
                'initialAvailability' => null,
                'pendingRequest' => $pendingSummary,
            ]);
        }

        /** @var AppointmentToken $token */
        $token = $validation['token'];
        /** @var Appointment $appointment */
        $appointment = $validation['appointment'];

        $identity = $identityResolver->resolve($appointment->tenant, $appointment->branch);
        $branchTz = $tokenService->resolveBranchTimezone($appointment);
        $todayInBranch = CarbonImmutable::now($branchTz)->toDateString();
        $horizonDays = $appointment->branch ? $appointment->branch->getMaxBookingHorizonDays() : 90;
        $maxDateInBranch = CarbonImmutable::now($branchTz)->addDays($horizonDays)->toDateString();

        $isOpenTime = $appointment->scheduling_type === 'open_time';
        $currentDay = $appointment->appointment_day?->format('Y-m-d') ?? $todayInBranch;
        $initialDay = $currentDay >= $todayInBranch ? $currentDay : $todayInBranch;
        if ($initialDay > $maxDateInBranch) {
            $initialDay = $todayInBranch;
        }
        $initialMonth = CarbonImmutable::parse($initialDay, $branchTz)->format('Y-m');

        if ($isOpenTime) {
            $timeLabel = 'Open Time — Visit Anytime';
            $dateOnlyLabel = $appointment->appointment_day?->format('l, F j, Y') ?? 'Scheduled Date';
            $dateLabel = "{$dateOnlyLabel} • Open Time — Visit Anytime";
            $durationMinutes = null;
        } else {
            $currentStart = $tokenService->resolveAppointmentStartInTimezone($appointment, $branchTz);
            $currentEndRaw = $appointment->getRawOriginal('scheduled_end_at') ?? $appointment->scheduled_end_at?->format('Y-m-d H:i:s');
            $currentEnd = is_string($currentEndRaw) && $currentEndRaw !== '' ? CarbonImmutable::parse($currentEndRaw, $branchTz) : null;

            $timeLabel = $currentStart && $currentEnd
                ? $currentStart->format('g:i A').' - '.$currentEnd->format('g:i A')
                : ($currentStart ? $currentStart->format('g:i A') : 'Scheduled Time');
            $dateOnlyLabel = $currentStart
                ? $currentStart->format('l, F j, Y')
                : ($appointment->appointment_day?->format('l, F j, Y') ?? 'Scheduled Date');
            $dateLabel = "{$dateOnlyLabel} • {$timeLabel}";
            $durationMinutes = $appointment->getDurationMinutesResolved()
                ?? ($appointment->branch ? $appointment->branch->getDefaultAppointmentDurationMinutes() : 60);
        }

        $statusLabel = match ($appointment->status) {
            'confirmed' => 'Confirmed',
            'pending_confirmation' => 'Pending Clinic Confirmation',
            default => ucfirst(str_replace('_', ' ', (string) $appointment->status)),
        };

        $existingPending = AppointmentRescheduleRequest::withoutGlobalScopes()
            ->where('appointment_id', (int) $appointment->id)
            ->where('status', AppointmentRescheduleRequest::STATUS_PENDING)
            ->latest('id')
            ->first();

        $pendingRequestProp = $existingPending ? [
            'id' => (int) $existingPending->id,
            'requestedDay' => $existingPending->requested_day?->format('Y-m-d'),
            'requestedDateLabel' => $existingPending->requested_day?->format('l, F j, Y'),
            'status' => $existingPending->status,
            'statusLabel' => 'Pending Clinic Approval',
        ] : null;

        $initialAvailability = $this->runWithAppointmentTenantContext($appointment, function () use ($availabilityService, $appointment, $initialMonth, $branchTz) {
            [$gridStart, $gridEnd] = $this->resolveMonthGridRange($initialMonth, $branchTz);
            $eval = $availabilityService->evaluateAppointmentRescheduleDates(
                $appointment,
                $gridStart->toDateString(),
                $gridEnd->toDateString()
            );

            return [
                'month' => $initialMonth,
                'dates' => $eval['dates'],
            ];
        });

        return Inertia::render('Appointments/PatientReschedule', [
            'viewState' => 'reschedule',
            'status' => 'ACTIVE',
            'message' => $isOpenTime
                ? 'This is an Open Time appointment — visit anytime during clinic hours. Choose another open clinic date.'
                : 'Your appointment time and duration will remain the same. Choose another available date.',
            'clinicName' => $identity->clinicName,
            'clinicLogoUrl' => $identity->logoUrl,
            'branchName' => $identity->branchName ?? ($appointment->branch?->name ?: 'Clinic Branch'),
            'clinicPhone' => $identity->clinicPhone,
            'clinicEmail' => $identity->replyToEmail,
            'appointment' => [
                'id' => (int) $appointment->id,
                'schedulingType' => (string) ($appointment->scheduling_type ?? 'fixed_one_hour'),
                'patientFirstName' => $appointment->patient?->first_name ?? 'Valued Patient',
                'doctorName' => User::formatDoctorName($appointment->dentist, 'Attending Dentist'),
                'clinicName' => $identity->clinicName,
                'branchName' => $identity->branchName ?? ($appointment->branch?->name ?: 'Clinic Branch'),
                'branchAddress' => $identity->clinicAddress ?? ($appointment->branch?->address ?: ''),
                'purpose' => $appointment->purpose ?: 'Dental Appointment',
                'appointmentDay' => $currentDay,
                'dateOnlyLabel' => $dateOnlyLabel,
                'timeLabel' => $timeLabel,
                'dateLabel' => $dateLabel,
                'durationMinutes' => $durationMinutes,
                'status' => (string) $appointment->status,
                'statusLabel' => $statusLabel,
                'revision' => (int) $appointment->revision,
                'rawToken' => $rawToken,
                'expiresAt' => $token->expires_at?->toIso8601String(),
            ],
            'bounds' => [
                'minDate' => $todayInBranch,
                'maxDate' => $maxDateInBranch,
                'initialDate' => $initialDay,
                'initialMonth' => $initialMonth,
                'branchTimezone' => $branchTz,
                'maxHorizonDays' => $horizonDays,
                'minAdvanceBookingMinutes' => $appointment->branch ? $appointment->branch->getMinAdvanceBookingMinutes() : 0,
            ],
            'initialAvailability' => $initialAvailability,
            'pendingRequest' => $pendingRequestProp,
        ]);
    }

    /**
     * Strictly read-only two-color calendar availability endpoint (`available` / `unavailable` dates only).
     * Exposes zero capacity numbers, zero time-slot lists, and zero patient identifiers.
     */
    public function availability(
        Request $request,
        AppointmentTokenService $tokenService,
        DentistAvailabilityService $availabilityService
    ): JsonResponse {
        $rawToken = (string) $request->query('token', '');
        $validation = $tokenService->validateRescheduleToken($rawToken);

        if (! $validation['valid']) {
            return response()->json([
                'success' => false,
                'error' => $validation['error'],
                'message' => $validation['message'],
            ], (int) $validation['status_code']);
        }

        /** @var Appointment $appointment */
        $appointment = $validation['appointment'];
        $branchTz = $tokenService->resolveBranchTimezone($appointment);
        $monthParam = trim((string) $request->query('month', ''));

        if ($monthParam === '') {
            $today = CarbonImmutable::now($branchTz);
            $monthParam = $today->format('Y-m');
        }

        $validator = Validator::make(['month' => $monthParam], [
            'month' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'error' => 'INVALID_MONTH',
                'message' => 'Please provide a valid calendar month (YYYY-MM).',
            ], 422);
        }

        return $this->runWithAppointmentTenantContext($appointment, function () use ($availabilityService, $appointment, $monthParam, $branchTz) {
            [$gridStart, $gridEnd] = $this->resolveMonthGridRange($monthParam, $branchTz);
            $eval = $availabilityService->evaluateAppointmentRescheduleDates(
                $appointment,
                $gridStart->toDateString(),
                $gridEnd->toDateString()
            );

            return response()->json([
                'success' => true,
                'month' => $monthParam,
                'branch_timezone' => $eval['branch_timezone'],
                'min_date' => $eval['min_date'],
                'max_date' => $eval['max_date'],
                'expected_revision' => (int) $appointment->revision,
                'dates' => $eval['dates'],
            ]);
        });
    }

    /**
     * Evaluate a single target date: confirms whether the original time is preserved
     * or returns a clear reason plus valid alternative time slots for explicit patient selection.
     */
    public function dateOptions(
        Request $request,
        AppointmentTokenService $tokenService,
        DentistAvailabilityService $availabilityService
    ): JsonResponse {
        $rawToken = (string) $request->query('token', '');
        $validation = $tokenService->validateRescheduleToken($rawToken);

        if (! $validation['valid']) {
            return response()->json([
                'success' => false,
                'error' => $validation['error'],
                'message' => $validation['message'],
            ], (int) $validation['status_code']);
        }

        $dateParam = trim((string) $request->query('date', ''));
        $validator = Validator::make(['date' => $dateParam], [
            'date' => ['required', 'date_format:Y-m-d'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'error' => 'INVALID_DATE',
                'message' => 'Please provide a valid date (YYYY-MM-DD).',
            ], 422);
        }

        /** @var Appointment $appointment */
        $appointment = $validation['appointment'];

        return $this->runWithAppointmentTenantContext($appointment, function () use ($availabilityService, $appointment, $dateParam) {
            $options = $availabilityService->evaluateDateRescheduleOptions($appointment, $dateParam);

            return response()->json([
                'success' => true,
                'expected_revision' => (int) $appointment->revision,
                ...$options,
            ]);
        });
    }

    /**
     * Execute atomic single-use date-only self-service reschedule request submission.
     * Creates a clinic-approval request and preserves the original appointment until approved.
     */
    public function submit(
        Request $request,
        PatientSelfServiceRescheduleAction $rescheduleAction,
        AppointmentTokenService $tokenService,
        ClinicEmailIdentityResolver $identityResolver
    ): JsonResponse {
        if ($request->hasAny(self::IMMUTABLE_REQUEST_FIELDS)) {
            return response()->json([
                'success' => false,
                'error' => 'APPOINTMENT_ATTRIBUTES_IMMUTABLE',
                'message' => 'Your appointment time, duration, dentist, branch, and procedure cannot be modified through email rescheduling. Only an available date may be chosen.',
            ], 422);
        }

        $validator = Validator::make($request->all(), [
            'token' => ['required', 'string', 'max:128'],
            'requested_day' => ['required', 'date_format:Y-m-d'],
            'alternative_slot' => ['nullable', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'expected_revision' => ['required', 'integer', 'min:1'],
            'reason' => ['nullable', 'string', 'max:250'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'error' => 'VALIDATION_ERROR',
                'message' => $validator->errors()->first() ?: 'Please select an available green date to submit your reschedule request.',
            ], 422);
        }

        $result = $rescheduleAction->execute($validator->validated());
        /** @var Appointment $appointment */
        $appointment = $result['appointment'];
        /** @var AppointmentRescheduleRequest $rescheduleRequest */
        $rescheduleRequest = $result['request'];
        $branchTz = $tokenService->resolveBranchTimezone($appointment);
        $identity = $identityResolver->resolve($appointment->tenant, $appointment->branch);

        $origDateLabel = CarbonImmutable::parse($result['original_day'], $branchTz)->format('l, F j, Y');
        $reqDateLabel = CarbonImmutable::parse($result['requested_day'], $branchTz)->format('l, F j, Y');

        return response()->json([
            'success' => true,
            'message' => 'Your reschedule request has been submitted and is awaiting clinic approval.',
            'request' => [
                'id' => (int) $rescheduleRequest->id,
                'schedulingType' => (string) ($appointment->scheduling_type ?? 'fixed_one_hour'),
                'status' => (string) $rescheduleRequest->status,
                'statusLabel' => 'Pending Clinic Approval',
                'originalDay' => $result['original_day'],
                'originalDateLabel' => $origDateLabel,
                'requestedDay' => $result['requested_day'],
                'requestedDateLabel' => $reqDateLabel,
                'timeLabel' => $result['time_label'],
                'durationMinutes' => $result['duration_minutes'] !== null ? (int) $result['duration_minutes'] : null,
                'purpose' => $appointment->purpose ?: 'Dental Appointment',
                'doctorName' => User::formatDoctorName($appointment->dentist, 'Attending Dentist'),
                'clinicName' => $identity->clinicName,
                'branchName' => $identity->branchName ?? ($appointment->branch?->name ?: 'Clinic Branch'),
            ],
        ]);
    }

    /**
     * Resolve the 42-day (6 weeks x 7 days) calendar grid spanning the requested YYYY-MM month.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    private function resolveMonthGridRange(string $month, string $timezone): array
    {
        $monthStart = CarbonImmutable::createFromFormat('Y-m-d', "{$month}-01", $timezone)->startOfDay();
        $gridStart = $monthStart->startOfWeek(CarbonImmutable::SUNDAY);
        $gridEnd = $gridStart->addDays(41);

        return [$gridStart, $gridEnd];
    }

    /**
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    private function runWithAppointmentTenantContext(Appointment $appointment, callable $callback): mixed
    {
        $tenant = $appointment->tenant;
        $prevContext = TenantContext::current();
        if ($tenant) {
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
        }

        try {
            return $callback();
        } finally {
            if ($prevContext !== null) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }
    }
}
