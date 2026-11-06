<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\RescheduleAppointmentRequest;
use App\Http\Requests\StoreAppointmentRequest;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class AppointmentCalendarController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Display the Legacy V1-mirrored Appointment Calendar.
     */
    public function index(Request $request): Response
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $user = $request->user();

        // Capability check
        $canView = $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext);
        $canCreate = $this->capabilityResolver->can($user, 'appointments.create', $tenantContext, $branchContext);

        if (! $canView && ! $canCreate) {
            abort(403, 'UNAUTHORIZED_APPOINTMENTS_VIEW');
        }

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $isReadOnly = $effectiveAccess->getSubscriptionState()->isReadOnlyMode();

        // 1. Fetch verified dentists assigned to this branch
        $dentists = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->join('branch_memberships', 'branch_memberships.user_id', '=', 'users.id')
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('dentist_profiles.verification_status', 'verified')
            ->where('dentist_profiles.status', 'active')
            ->where('branch_memberships.branch_id', $branchId)
            ->where('branch_memberships.status', 'active')
            ->select([
                'users.id',
                'users.first_name',
                'users.last_name',
                'dentist_profiles.specialization',
                'dentist_profiles.license_number',
            ])
            ->get()
            ->map(fn ($d) => [
                'id' => (int) $d->id,
                'name' => 'Dr. '.$d->first_name.' '.$d->last_name,
                'specialization' => $d->specialization ?? 'General Dentistry',
                'license_number' => $d->license_number,
            ])
            ->values()
            ->all();

        // Selected dentist filter (0 = All Doctors by default, matching Legacy V1)
        $selectedDentistId = (int) $request->input('dentist_id', 0);

        // 2. Fetch accessible patients for booking modal (strictly scoped to tenant and active branch unless org admin)
        $patientsQuery = Patient::where('tenant_id', $tenantId);
        if (! $branchContext->isOrgAdminBypass() && $branchId > 0) {
            $patientsQuery->whereHas('branchAssignments', function ($sub) use ($tenantId, $branchId) {
                $sub->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId);
            });
        }

        $patients = $patientsQuery
            ->orderBy('last_name')
            ->orderBy('first_name')
            ->limit(100)
            ->get()
            ->map(fn ($p) => [
                'id' => (int) $p->id,
                'chart_number' => $p->chart_number,
                'name' => trim("{$p->last_name}, {$p->first_name} {$p->middle_name}"),
                'dob' => $p->dob?->format('Y-m-d'),
                'gender' => $p->gender,
            ])
            ->values()
            ->all();

        // 3. Date range for calendar
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        $dateParam = $request->input('date');
        $monthParam = $request->input('month', $dateParam ? substr((string) $dateParam, 0, 7) : now($timezone)->format('Y-m'));
        $currentDate = $dateParam ? (string) $dateParam : now($timezone)->format('Y-m-d');

        if ($request->filled('start') && $request->filled('end')) {
            $rangeStart = Carbon::parse($request->input('start'), $timezone)->format('Y-m-d 00:00:00');
            $rangeEnd = Carbon::parse($request->input('end'), $timezone)->format('Y-m-d 23:59:59');
        } else {
            // Buffer 7 days prior and 7 days after so cross-month days in FullCalendar grid render smoothly
            $rangeStart = Carbon::parse($monthParam.'-01', $timezone)->startOfMonth()->subDays(7)->format('Y-m-d 00:00:00');
            $rangeEnd = Carbon::parse($monthParam.'-01', $timezone)->endOfMonth()->addDays(7)->format('Y-m-d 23:59:59');
        }

        // 4. Appointments query (includes fixed time slot appointments and open-time date appointments)
        $startDate = Carbon::parse($rangeStart, $timezone)->format('Y-m-d');
        $endDate = Carbon::parse($rangeEnd, $timezone)->format('Y-m-d');

        $appointmentsQuery = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->active()
            ->where(function ($q) use ($rangeStart, $rangeEnd, $startDate, $endDate) {
                $q->whereBetween('scheduled_start_at', [$rangeStart, $rangeEnd])
                    ->orWhere(function ($openQ) use ($startDate, $endDate) {
                        $openQ->where('scheduling_type', 'open_time')
                            ->whereBetween('appointment_day', [$startDate, $endDate]);
                    });
            })
            ->with(['patient', 'dentist']);

        if ($selectedDentistId > 0) {
            $appointmentsQuery->where('dentist_user_id', $selectedDentistId);
        }

        $appointments = $appointmentsQuery->orderByRaw('COALESCE(scheduled_start_at, CONCAT(appointment_day, " 00:00:00")) ASC')->get()->map(function ($appt) {
            $patient = $appt->patient;
            $dentist = $appt->dentist;

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = $dentist
                ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
                : 'Assigned Dentist';

            $isOpenTime = $appt->scheduling_type === 'open_time';

            return [
                'id' => (int) $appt->id,
                'patient_id' => (int) $appt->patient_id,
                'patient_name' => $patientName,
                'patient_chart_number' => $patient?->chart_number,
                'dentist_user_id' => (int) $appt->dentist_user_id,
                'dentist_name' => $dentistName,
                'scheduling_type' => $appt->scheduling_type,
                'appointment_day' => $appt->appointment_day?->format('Y-m-d') ?? substr((string) $appt->scheduled_start_at, 0, 10),
                'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                'time_label' => $isOpenTime ? 'Open' : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Queue'),
                'status' => $appt->status,
                'revision' => (int) $appt->revision,
                'notes' => $appt->notes,
            ];
        })->values()->all();

        // 5. Walk-in intake count for today
        $todayDate = now($timezone)->format('Y-m-d');
        $walkInsTodayCount = WalkInIntake::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('arrival_day', $todayDate)
            ->pending()
            ->count();

        return Inertia::render('Appointments/Calendar', [
            'tenant' => [
                'id' => $tenantId,
                'name' => $tenantContext->getTenantName(),
            ],
            'branch' => [
                'id' => $branchId,
                'name' => $branchContext->getBranchName(),
                'timezone' => $timezone,
            ],
            'dentists' => $dentists,
            'patients' => $patients,
            'selectedDentistId' => $selectedDentistId,
            'currentMonth' => $monthParam,
            'currentDate' => $currentDate,
            'appointments' => $appointments,
            'walkInsTodayCount' => $walkInsTodayCount,
            'canCreate' => $canCreate && ! $isReadOnly,
            'isReadOnly' => $isReadOnly,
        ]);
    }

    /**
     * Return FullCalendar events feed via JSON.
     */
    public function events(Request $request): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $user = $request->user();

        $canView = $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext);
        if (! $canView) {
            return response()->json(['success' => false, 'message' => 'Unauthorized.'], 403);
        }

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        $startInput = (string) $request->input('start', now($timezone)->startOfMonth()->subDays(7)->format('Y-m-d'));
        $endInput = (string) $request->input('end', now($timezone)->endOfMonth()->addDays(7)->format('Y-m-d'));

        $rangeStart = Carbon::parse($startInput, $timezone)->startOfDay()->format('Y-m-d H:i:s');
        $rangeEnd = Carbon::parse($endInput, $timezone)->endOfDay()->format('Y-m-d H:i:s');

        $startDate = Carbon::parse($startInput, $timezone)->format('Y-m-d');
        $endDate = Carbon::parse($endInput, $timezone)->format('Y-m-d');

        $query = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->active()
            ->where(function ($q) use ($rangeStart, $rangeEnd, $startDate, $endDate) {
                $q->whereBetween('scheduled_start_at', [$rangeStart, $rangeEnd])
                    ->orWhere(function ($openQ) use ($startDate, $endDate) {
                        $openQ->where('scheduling_type', 'open_time')
                            ->whereBetween('appointment_day', [$startDate, $endDate]);
                    });
            })
            ->with(['patient', 'dentist']);

        $selectedDentistId = (int) $request->input('dentist_id', 0);
        if ($selectedDentistId > 0) {
            $query->where('dentist_user_id', $selectedDentistId);
        }

        $events = $query->orderByRaw('COALESCE(scheduled_start_at, CONCAT(appointment_day, " 00:00:00")) ASC')->get()->map(function ($appt) {
            $patient = $appt->patient;
            $dentist = $appt->dentist;

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = $dentist
                ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
                : 'Assigned Dentist';

            $colorPalette = match ($appt->status) {
                'confirmed' => ['bg' => '#e7f5f9', 'border' => '#2897b3', 'text' => '#0e4b5c'],
                'in_progress' => ['bg' => '#fef9c3', 'border' => '#c5a059', 'text' => '#785312'],
                'completed' => ['bg' => '#d1fae5', 'border' => '#10b981', 'text' => '#065f46'],
                'cancelled' => ['bg' => '#f3f4f6', 'border' => '#9ca3af', 'text' => '#6b7280'],
                'no_show' => ['bg' => '#fee2e2', 'border' => '#f43f5e', 'text' => '#9f1239'],
                default => ['bg' => '#f1f5f9', 'border' => '#354a78', 'text' => '#122a50'],
            };

            $isOpenTime = $appt->scheduling_type === 'open_time';
            $dayStr = $appt->appointment_day?->format('Y-m-d') ?? substr((string) $appt->scheduled_start_at, 0, 10);
            $startStr = $isOpenTime ? $dayStr : $appt->scheduled_start_at?->format('Y-m-d\TH:i:s');
            $endStr = $isOpenTime ? $dayStr : $appt->scheduled_end_at?->format('Y-m-d\TH:i:s');

            return [
                'id' => (string) $appt->id,
                'title' => "{$patientName} ({$dentistName})",
                'allDay' => $isOpenTime,
                'start' => $startStr,
                'end' => $endStr,
                'backgroundColor' => $colorPalette['bg'],
                'borderColor' => $colorPalette['border'],
                'textColor' => $colorPalette['text'],
                'extendedProps' => [
                    'id' => (int) $appt->id,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $patientName,
                    'patient_chart_number' => $patient?->chart_number,
                    'dentist_user_id' => (int) $appt->dentist_user_id,
                    'dentist_name' => $dentistName,
                    'scheduling_type' => $appt->scheduling_type,
                    'appointment_day' => $dayStr,
                    'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                    'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                    'time_label' => $isOpenTime ? 'Open' : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Queue'),
                    'status' => $appt->status,
                    'revision' => (int) $appt->revision,
                    'notes' => $appt->notes,
                ],
            ];
        });

        return response()->json($events)
            ->header('Cache-Control', 'no-store, private');
    }

    /**
     * Return available slots for a dentist and date via JSON.
     */
    public function slots(Request $request, DentistAvailabilityService $availabilityService): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $dentistUserId = (int) $request->input('dentist_user_id');
        $appointmentDay = (string) $request->input('appointment_day');
        $excludeAppointmentId = $request->filled('exclude_appointment_id')
            ? (int) $request->input('exclude_appointment_id')
            : null;

        if (! $dentistUserId || ! $appointmentDay) {
            return response()->json(['success' => false, 'message' => 'Missing dentist or date parameter.'], 422);
        }

        try {
            $data = $availabilityService->getAvailableSlots(
                (int) $tenantContext->getTenantId(),
                (int) $branchContext->getBranchId(),
                $dentistUserId,
                $appointmentDay,
                $excludeAppointmentId
            );

            return response()->json(['success' => true, 'data' => $data]);
        } catch (\DomainException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        }
    }

    /**
     * Store a newly created appointment.
     */
    public function store(StoreAppointmentRequest $request, CreateAppointmentAction $action): RedirectResponse|JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $appointment = $action->execute(
            $request->validated(),
            $request->user(),
            $tenantContext,
            $branchContext
        );

        if ($request->wantsJson()) {
            $appointment->loadMissing(['patient', 'dentist']);
            $patient = $appointment->patient;
            $dentist = $appointment->dentist;

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = $dentist
                ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
                : 'Assigned Dentist';

            return response()->json([
                'success' => true,
                'message' => 'Appointment created successfully.',
                'appointment' => [
                    'id' => (int) $appointment->id,
                    'patient_id' => (int) $appointment->patient_id,
                    'patient_name' => $patientName,
                    'patient_chart_number' => $patient?->chart_number,
                    'dentist_user_id' => (int) $appointment->dentist_user_id,
                    'dentist_name' => $dentistName,
                    'scheduling_type' => $appointment->scheduling_type,
                    'appointment_day' => $appointment->appointment_day?->format('Y-m-d'),
                    'scheduled_start_at' => $appointment->scheduled_start_at?->format('Y-m-d H:i:s'),
                    'scheduled_end_at' => $appointment->scheduled_end_at?->format('Y-m-d H:i:s'),
                    'time_label' => $appointment->scheduled_start_at ? $appointment->scheduled_start_at->format('h:i A') : 'Queue',
                    'status' => $appointment->status,
                    'revision' => (int) $appointment->revision,
                    'notes' => $appointment->notes,
                ],
            ], 201);
        }

        return redirect()->route('app.calendar.index', [
            'dentist_id' => $appointment->dentist_user_id,
            'month' => substr((string) $appointment->appointment_day->format('Y-m-d'), 0, 7),
        ])->with('flash', [
            'type' => 'success',
            'message' => 'Appointment scheduled successfully.',
            'appointment_id' => $appointment->id,
        ]);
    }

    /**
     * Reschedule an existing appointment (via slide-over drawer or calendar drag-and-drop).
     */
    public function reschedule(
        RescheduleAppointmentRequest $request,
        string $appointment,
        RescheduleAppointmentAction $action
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        // Resolve explicitly inside the authoritative tenant AFTER context middleware. Implicit route-model
        // binding runs before `tenant.context` and fails closed on the tenant-scoped model. Unknown or
        // cross-tenant ids are indistinguishable (404) so existence is never leaked.
        $appointment = Appointment::query()
            ->where('tenant_id', (int) $tenantContext->getTenantId())
            ->whereKey($appointment)
            ->first();

        if (! $appointment) {
            return response()->json(['message' => 'Appointment not found in active branch.', 'error' => 'APPOINTMENT_NOT_FOUND'], 404);
        }

        $updated = $action->execute(
            $appointment,
            $request->validated(),
            $request->user(),
            $tenantContext,
            $branchContext
        );

        $updated->loadMissing(['patient', 'dentist']);
        $patient = $updated->patient;
        $dentist = $updated->dentist;

        $patientName = $patient
            ? trim("{$patient->last_name}, {$patient->first_name}")
            : 'Unknown Patient';

        $dentistName = $dentist
            ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
            : 'Assigned Dentist';

        return response()->json([
            'success' => true,
            'message' => 'Appointment rescheduled successfully.',
            'replayed' => (bool) $updated->getAttribute('idempotent_replay'),
            'appointment' => [
                'id' => (int) $updated->id,
                'patient_id' => (int) $updated->patient_id,
                'patient_name' => $patientName,
                'patient_chart_number' => $patient?->chart_number,
                'dentist_user_id' => (int) $updated->dentist_user_id,
                'dentist_name' => $dentistName,
                'scheduling_type' => $updated->scheduling_type,
                'appointment_day' => $updated->appointment_day?->format('Y-m-d'),
                'scheduled_start_at' => $updated->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $updated->scheduled_end_at?->format('Y-m-d H:i:s'),
                'time_label' => $updated->scheduled_start_at ? $updated->scheduled_start_at->format('h:i A') : 'Queue',
                'status' => $updated->status,
                'revision' => (int) $updated->revision,
                'notes' => $updated->notes,
            ],
        ]);
    }
}
