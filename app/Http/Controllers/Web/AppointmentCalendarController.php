<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Queue\Actions\CallQueuePatientAction;
use App\Domains\Queue\Actions\CheckInQueueTicketAction;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\RescheduleAppointmentRequest;
use App\Http\Requests\StoreAppointmentRequest;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\ProcedureTemplate;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Models\WalkInIntake;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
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
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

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
                'dentist_profiles.queue_status',
            ])
            ->get()
            ->map(fn ($d) => [
                'id' => (int) $d->id,
                'name' => User::formatDoctorName($d),
                'specialization' => $d->specialization ?? 'General Dentistry',
                'license_number' => $d->license_number,
                'queue_status' => $d->queue_status ?? 'available',
            ])
            ->values()
            ->all();

        $dentistMetaById = collect($dentists)->keyBy('id');

        // Selected dentist filter (0 = All Doctors by default, matching Legacy V1)
        $selectedDentistId = (int) $request->input('dentist_id', 0);

        // 2. Fetch accessible patients for booking modal (strictly scoped to tenant and active branch when branch-assigned)
        $patientsQuery = Patient::where('tenant_id', $tenantId)
            ->where('status', 'active');
        if (! $branchContext->isOrgAdminBypass() && $branchId > 0) {
            $patientsQuery->where(function ($sub) use ($tenantId, $branchId) {
                $sub->whereHas('branchAssignments', function ($ba) use ($tenantId, $branchId) {
                    $ba->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('branch_id', $branchId);
                })->orWhereDoesntHave('branchAssignments', function ($ba) use ($tenantId) {
                    $ba->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId);
                });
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

        $appointments = $appointmentsQuery->orderByRaw('COALESCE(scheduled_start_at, CONCAT(appointment_day, " 00:00:00")) ASC')->get()->map(function ($appt) use ($dentistMetaById) {
            $patient = $appt->patient;
            $dentist = $appt->dentist;
            $dentistMeta = $dentistMetaById->get((int) $appt->dentist_user_id);

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = User::formatDoctorName($dentist, 'Assigned Dentist');

            $isOpenTime = $appt->scheduling_type === 'open_time';

            return [
                'id' => (int) $appt->id,
                'branch_id' => (int) $appt->branch_id,
                'patient_id' => (int) $appt->patient_id,
                'patient_name' => $patientName,
                'patient_chart_number' => $patient?->chart_number,
                'dentist_user_id' => (int) $appt->dentist_user_id,
                'dentist_name' => $dentistName,
                'dentist_specialization' => $dentistMeta['specialization'] ?? 'General Dentistry',
                'dentist_queue_status' => $dentistMeta['queue_status'] ?? 'available',
                'scheduling_type' => $appt->scheduling_type,
                'purpose' => $appt->purpose,
                'appointment_day' => $appt->appointment_day?->format('Y-m-d') ?? substr((string) $appt->scheduled_start_at, 0, 10),
                'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                'duration_minutes' => $appt->getDurationMinutesResolved(),
                'time_label' => $isOpenTime ? 'Open' : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Queue'),
                'status' => $appt->status,
                'revision' => (int) $appt->revision,
                'notes' => $appt->notes,
            ];
        })->values()->all();

        $templateSuggestions = ProcedureTemplate::where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->where(function ($q) use ($branchId) {
                $q->whereNull('branch_id')->orWhere('branch_id', $branchId);
            })
            ->orderBy('sort_order')
            ->orderBy('finding_text')
            ->get(['finding_text', 'trigger_keyword'])
            ->flatMap(fn ($t) => array_filter([trim((string) $t->finding_text), trim((string) $t->trigger_keyword)]))
            ->all();

        $procedureSuggestions = collect(array_merge([
            'Consultation',
            'Dental Prophylaxis',
            'Tooth Extraction',
            'Composite Restoration',
            'Root Canal Therapy',
            'Orthodontic Adjustment',
            'Follow-Up Checkup',
            'Periapical X-Ray',
            'Dental Crown',
            'Scaling & Polishing',
        ], $templateSuggestions))
            ->map(fn ($s) => trim((string) $s))
            ->filter()
            ->unique(fn ($s) => mb_strtolower($s))
            ->values()
            ->all();

        // 5. Walk-in intake count for today
        $todayDate = now($timezone)->format('Y-m-d');
        $walkInsTodayCount = WalkInIntake::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('arrival_day', $todayDate)
            ->pending()
            ->count();

        $capacityService = app(\App\Domains\Appointment\Services\BranchCapacityService::class);
        $branchCapacity = $branch ? $capacityService->getBranchDayHourlyCapacity($branch, $currentDate) : null;
        $authorizedBranches = $this->getAuthorizedBranchesList($user, $tenantId, $branchContext, $branchId);

        return Inertia::render('Appointments/Calendar', [
            'dentists' => $dentists,
            'patients' => $patients,
            'selectedDentistId' => $selectedDentistId,
            'currentMonth' => $monthParam,
            'currentDate' => $currentDate,
            'appointments' => $appointments,
            'walkInsTodayCount' => $walkInsTodayCount,
            'canCreate' => $canCreate && ! $isReadOnly,
            'isReadOnly' => $isReadOnly,
            'procedureSuggestions' => $procedureSuggestions,
            'branchCapacity' => $branchCapacity,
            'authorizedBranches' => $authorizedBranches,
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
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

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

        $dentistProfiles = DentistProfile::where('tenant_id', $tenantId)
            ->get(['user_id', 'specialization', 'queue_status'])
            ->keyBy('user_id');

        $events = $query->orderByRaw('COALESCE(scheduled_start_at, CONCAT(appointment_day, " 00:00:00")) ASC')->get()->map(function ($appt) use ($dentistProfiles) {
            $patient = $appt->patient;
            $dentist = $appt->dentist;
            $dentistProfile = $dentistProfiles->get((int) $appt->dentist_user_id);

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = User::formatDoctorName($dentist, 'Assigned Dentist');

            $colorPalette = match ($appt->status) {
                'pending_confirmation', 'pending', 'scheduled' => ['bg' => '#fef9c3', 'border' => '#f59e0b', 'text' => '#92400e'],
                'confirmed' => ['bg' => '#ecfdf5', 'border' => '#10b981', 'text' => '#065f46'],
                'checked_in', 'waiting', 'arrived', 'seated' => ['bg' => '#e0f2fe', 'border' => '#0284c7', 'text' => '#0369a1'],
                'in_progress', 'in_treatment', 'in_chair', 'started' => ['bg' => '#f5f3ff', 'border' => '#8b5cf6', 'text' => '#6b21a8'],
                'needs_reschedule', 'reschedule' => ['bg' => '#fff7ed', 'border' => '#f97316', 'text' => '#9a3412'],
                'completed' => ['bg' => '#ecfeff', 'border' => '#06b6d4', 'text' => '#0e7490'],
                'cancelled', 'transferred' => ['bg' => '#f8fafc', 'border' => '#94a3b8', 'text' => '#64748b'],
                'no_show' => ['bg' => '#fef2f2', 'border' => '#ef4444', 'text' => '#991b1b'],
                default => ['bg' => '#fef9c3', 'border' => '#f59e0b', 'text' => '#92400e'],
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
                    'branch_id' => (int) $appt->branch_id,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $patientName,
                    'patient_chart_number' => $patient?->chart_number,
                    'dentist_user_id' => (int) $appt->dentist_user_id,
                    'dentist_name' => $dentistName,
                    'dentist_specialization' => $dentistProfile?->specialization ?? 'General Dentistry',
                    'dentist_queue_status' => $dentistProfile?->queue_status ?? 'available',
                    'scheduling_type' => $appt->scheduling_type,
                    'purpose' => $appt->purpose,
                    'appointment_day' => $dayStr,
                    'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                    'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                    'duration_minutes' => $appt->getDurationMinutesResolved(),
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

        $user = $request->user();
        $canViewSlots = $user && (
            $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.create', $tenantContext, $branchContext)
        );

        if (! $canViewSlots) {
            return response()->json(['success' => false, 'message' => 'Unauthorized to view appointment slots.'], 403);
        }

        $dentistUserId = (int) $request->input('dentist_user_id');
        $appointmentDay = (string) $request->input('appointment_day');
        $excludeAppointmentId = $request->filled('exclude_appointment_id')
            ? (int) $request->input('exclude_appointment_id')
            : null;
        $requestedBranchId = $request->filled('branch_id') ? (int) $request->input('branch_id') : null;
        $targetBranchId = $this->resolveAuthorizedBranchId(
            $user,
            (int) $tenantContext->getTenantId(),
            $branchContext,
            $requestedBranchId
        );

        if (! $dentistUserId || ! $appointmentDay) {
            return response()->json(['success' => false, 'message' => 'Missing dentist or date parameter.'], 422);
        }

        try {
            $data = $availabilityService->getAvailableSlots(
                (int) $tenantContext->getTenantId(),
                $targetBranchId,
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
     * Return branch-level hourly capacity & scheduling config for any authorized date/branch.
     */
    public function capacity(Request $request, \App\Domains\Appointment\Services\BranchCapacityService $capacityService): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $user = $request->user();
        $canView = $user && (
            $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.create', $tenantContext, $branchContext)
        );
        if (! $canView) {
            return response()->json(['success' => false, 'message' => 'Unauthorized.'], 403);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        if (! $branch) {
            return response()->json(['success' => false, 'message' => 'Branch not found.'], 404);
        }

        $appointmentDay = (string) ($request->input('appointment_day') ?: now($branch->getTimezone())->format('Y-m-d'));
        $excludeAppointmentId = $request->filled('exclude_appointment_id')
            ? (int) $request->input('exclude_appointment_id')
            : null;

        return response()->json([
            'success' => true,
            'data' => $capacityService->getBranchDayHourlyCapacity($branch, $appointmentDay, $excludeAppointmentId),
        ]);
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
            $dentistProfile = DentistProfile::where('tenant_id', (int) $tenantContext->getTenantId())
                ->where('user_id', (int) $appointment->dentist_user_id)
                ->first(['specialization', 'queue_status']);

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = User::formatDoctorName($dentist, 'Assigned Dentist');

            $isOpenTime = $appointment->scheduling_type === 'open_time';

            return response()->json([
                'success' => true,
                'message' => 'Appointment created successfully.',
                'appointment' => [
                    'id' => (int) $appointment->id,
                    'branch_id' => (int) $appointment->branch_id,
                    'patient_id' => (int) $appointment->patient_id,
                    'patient_name' => $patientName,
                    'patient_chart_number' => $patient?->chart_number,
                    'dentist_user_id' => (int) $appointment->dentist_user_id,
                    'dentist_name' => $dentistName,
                    'dentist_specialization' => $dentistProfile?->specialization ?? 'General Dentistry',
                    'dentist_queue_status' => $dentistProfile?->queue_status ?? 'available',
                    'scheduling_type' => $appointment->scheduling_type,
                    'purpose' => $appointment->purpose,
                    'appointment_day' => $appointment->appointment_day?->format('Y-m-d'),
                    'scheduled_start_at' => $appointment->scheduled_start_at?->format('Y-m-d H:i:s'),
                    'scheduled_end_at' => $appointment->scheduled_end_at?->format('Y-m-d H:i:s'),
                    'duration_minutes' => $appointment->getDurationMinutesResolved(),
                    'time_label' => $isOpenTime ? 'Open' : ($appointment->scheduled_start_at ? $appointment->scheduled_start_at->format('h:i A') : 'Queue'),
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
        $dentistProfile = DentistProfile::where('tenant_id', (int) $tenantContext->getTenantId())
            ->where('user_id', (int) $updated->dentist_user_id)
            ->first(['specialization', 'queue_status']);

        $patientName = $patient
            ? trim("{$patient->last_name}, {$patient->first_name}")
            : 'Unknown Patient';

        $dentistName = User::formatDoctorName($dentist, 'Assigned Dentist');

        $isOpenTime = $updated->scheduling_type === 'open_time';

        return response()->json([
            'success' => true,
            'message' => 'Appointment rescheduled successfully.',
            'replayed' => (bool) $updated->getAttribute('idempotent_replay'),
            'appointment' => [
                'id' => (int) $updated->id,
                'branch_id' => (int) $updated->branch_id,
                'patient_id' => (int) $updated->patient_id,
                'patient_name' => $patientName,
                'patient_chart_number' => $patient?->chart_number,
                'dentist_user_id' => (int) $updated->dentist_user_id,
                'dentist_name' => $dentistName,
                'dentist_specialization' => $dentistProfile?->specialization ?? 'General Dentistry',
                'dentist_queue_status' => $dentistProfile?->queue_status ?? 'available',
                'scheduling_type' => $updated->scheduling_type,
                'purpose' => $updated->purpose,
                'appointment_day' => $updated->appointment_day?->format('Y-m-d'),
                'scheduled_start_at' => $updated->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $updated->scheduled_end_at?->format('Y-m-d H:i:s'),
                'duration_minutes' => $updated->getDurationMinutesResolved(),
                'time_label' => $isOpenTime ? 'Open' : ($updated->scheduled_start_at ? $updated->scheduled_start_at->format('h:i A') : 'Queue'),
                'status' => $updated->status,
                'revision' => (int) $updated->revision,
                'notes' => $updated->notes,
            ],
        ]);
    }

    /**
     * Async patient search for Calendar patient search & appointment booking modal.
     */
    public function patients(Request $request): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

        $canSearch = $this->capabilityResolver->can($user, 'appointments.create', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'patients.view', $tenantContext, $branchContext);

        if (! $canSearch) {
            return response()->json(['success' => false, 'message' => 'Unauthorized.'], 403);
        }

        $validated = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'limit' => ['nullable', 'integer', 'min:5', 'max:50'],
        ]);

        $query = Patient::where('tenant_id', $tenantId)
            ->where('status', 'active');

        $this->scopePatientQueryToAuthorizedBranches($query, $tenantId, $branchContext, $branchId);

        $limit = (int) ($validated['limit'] ?? 25);
        $cryptoService = app(\App\Domains\Patient\Services\PatientCryptoService::class);
        $phoneNormalizer = app(\App\Domains\Patient\Services\PhoneNormalizationService::class);

        $term = trim(preg_replace('/\s+/u', ' ', (string) ($validated['q'] ?? '')) ?? '');
        if ($term !== '') {
            $phoneHmac = null;
            try {
                $normalizedPhone = $phoneNormalizer->normalize($term, 'PH');
                $phoneHmac = $cryptoService->computePhoneHmac($normalizedPhone);
            } catch (\InvalidArgumentException) {
                // Non-phone queries skip blind-index phone lookup.
            }

            $tokens = array_slice(
                preg_split('/[\s,]+/u', $term, -1, PREG_SPLIT_NO_EMPTY) ?: [],
                0,
                5
            );
            $query->where(function ($outer) use ($term, $tokens, $phoneHmac) {
                $escapedPhrase = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term);
                $likePhrase = "%{$escapedPhrase}%";
                $outer->where('chart_number', 'LIKE', $likePhrase)
                    ->orWhereRaw("CONCAT_WS(' ', first_name, middle_name, last_name) LIKE ?", [$likePhrase])
                    ->orWhereRaw("CONCAT_WS(' ', last_name, first_name, middle_name) LIKE ?", [$likePhrase])
                    ->orWhereRaw("CONCAT(last_name, ', ', first_name) LIKE ?", [$likePhrase]);

                if ($phoneHmac !== null) {
                    $outer->orWhere('phone_lookup_hmac', $phoneHmac);
                }

                if (count($tokens) > 1) {
                    $outer->orWhere(function ($tokenGroup) use ($tokens) {
                        foreach ($tokens as $tok) {
                            $escapedTok = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $tok);
                            $likeTok = "%{$escapedTok}%";
                            $tokenGroup->where(function ($fieldGroup) use ($likeTok) {
                                $fieldGroup->where('chart_number', 'LIKE', $likeTok)
                                    ->orWhere('first_name', 'LIKE', $likeTok)
                                    ->orWhere('middle_name', 'LIKE', $likeTok)
                                    ->orWhere('last_name', 'LIKE', $likeTok);
                            });
                        }
                    });
                } else {
                    $outer->orWhere('first_name', 'LIKE', $likePhrase)
                        ->orWhere('middle_name', 'LIKE', $likePhrase)
                        ->orWhere('last_name', 'LIKE', $likePhrase);
                }
            });
        }

        $canViewContact = $this->capabilityResolver->can($user, 'patients.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext);

        $patients = $query
            ->orderBy('last_name')
            ->orderBy('first_name')
            ->limit($limit)
            ->get()
            ->unique('id')
            ->map(function (Patient $p) use ($cryptoService, $canViewContact) {
                return [
                    'id' => (int) $p->id,
                    'chart_number' => $p->chart_number,
                    'name' => trim(preg_replace('/\s+/', ' ', "{$p->last_name}, {$p->first_name} {$p->middle_name}") ?? ''),
                    'masked_phone' => $canViewContact ? $this->formatMaskedPhone($cryptoService, $p->phone_ciphertext) : null,
                    'dob' => $p->dob?->format('Y-m-d'),
                    'gender' => $p->gender,
                ];
            })
            ->values()
            ->all();

        return response()->json([
            'success' => true,
            'patients' => $patients,
        ]);
    }

    /**
     * Read-only paginated appointment directory for the general Calendar All-Appointments view.
     * Reuses the same filter, sorting, and pagination contract as patient-filtered history.
     */
    public function appointmentsList(Request $request): JsonResponse
    {
        return $this->appointmentsDirectoryResponse($request, null);
    }

    /**
     * Read-only paginated appointment history for a selected patient inside Calendar.
     * Enforces tenant + branch authorization and includes all appointment statuses across all dates.
     */
    public function patientAppointments(Request $request, int $patientId): JsonResponse
    {
        return $this->appointmentsDirectoryResponse($request, $patientId);
    }

    private function appointmentsDirectoryResponse(Request $request, ?int $patientId): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

        if (! $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)) {
            return response()->json(['success' => false, 'message' => 'Unauthorized.'], 403);
        }

        $validated = $request->validate([
            'filter' => ['nullable', 'in:all,upcoming,past,cancelled'],
            'sort_by' => ['nullable', 'in:date,time,patient,status,doctor'],
            'sort_dir' => ['nullable', 'in:asc,desc'],
            'sort' => ['nullable', 'in:date_newest,date_oldest,time_earliest,time_latest,patient_az,patient_za'],
            'dentist_id' => ['nullable', 'integer', 'min:0'],
            'branch_id' => ['nullable', 'integer', 'min:0'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        $patient = null;
        if ($patientId !== null) {
            $patientQuery = Patient::where('tenant_id', $tenantId)->where('id', $patientId);
            $this->scopePatientQueryToAuthorizedBranches($patientQuery, $tenantId, $branchContext, $branchId);
            $patient = $patientQuery->first();

            if (! $patient) {
                return response()->json(['success' => false, 'message' => 'Patient not found or unauthorized in this branch.'], 404);
            }
        }

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $todayDate = now($timezone)->format('Y-m-d');

        $baseQuery = Appointment::where('appointments.tenant_id', $tenantId);
        if ($patient !== null) {
            $baseQuery->where('appointments.patient_id', (int) $patient->id);
        }

        $filterBranchId = (int) ($validated['branch_id'] ?? 0);
        if ($filterBranchId > 0) {
            $authorizedBranchId = $this->resolveAuthorizedBranchId($user, $tenantId, $branchContext, $filterBranchId);
            $baseQuery->where('appointments.branch_id', $authorizedBranchId);
        } elseif (! $branchContext->isOrgAdminBypass() && $branchId > 0) {
            $baseQuery->where('appointments.branch_id', $branchId);
        }

        $dentistFilterId = (int) ($validated['dentist_id'] ?? 0);
        if ($patient === null && $dentistFilterId > 0) {
            $baseQuery->where('appointments.dentist_user_id', $dentistFilterId);
        }

        $pastStatuses = ['completed', 'no_show'];
        $terminalOrNonUpcoming = ['cancelled', 'no_show', 'completed', 'transferred'];

        $counts = [
            'all' => (clone $baseQuery)->count(),
            'upcoming' => (clone $baseQuery)
                ->whereNotIn('appointments.status', $terminalOrNonUpcoming)
                ->where('appointments.appointment_day', '>=', $todayDate)
                ->count(),
            'past' => (clone $baseQuery)->where(function ($q) use ($pastStatuses, $todayDate) {
                $q->whereIn('appointments.status', $pastStatuses)
                    ->orWhere(function ($sub) use ($todayDate) {
                        $sub->where('appointments.status', '!=', 'cancelled')
                            ->where('appointments.appointment_day', '<', $todayDate);
                    });
            })->count(),
            'cancelled' => (clone $baseQuery)->where('appointments.status', 'cancelled')->count(),
        ];

        $nextUpcomingId = (clone $baseQuery)
            ->whereNotIn('appointments.status', $terminalOrNonUpcoming)
            ->where('appointments.appointment_day', '>=', $todayDate)
            ->orderByRaw('COALESCE(appointments.scheduled_start_at, CONCAT(appointments.appointment_day, " 00:00:00")) ASC')
            ->orderBy('appointments.id')
            ->value('appointments.id');

        $filter = (string) ($validated['filter'] ?? 'all');
        $filteredQuery = clone $baseQuery;
        if ($filter === 'upcoming') {
            $filteredQuery->whereNotIn('appointments.status', $terminalOrNonUpcoming)
                ->where('appointments.appointment_day', '>=', $todayDate);
        } elseif ($filter === 'past') {
            $filteredQuery->where(function ($q) use ($pastStatuses, $todayDate) {
                $q->whereIn('appointments.status', $pastStatuses)
                    ->orWhere(function ($sub) use ($todayDate) {
                        $sub->where('appointments.status', '!=', 'cancelled')
                            ->where('appointments.appointment_day', '<', $todayDate);
                    });
            });
        } elseif ($filter === 'cancelled') {
            $filteredQuery->where('appointments.status', 'cancelled');
        }

        // Resolve sort field + direction cleanly (support both new sort_by/sort_dir and legacy sort param)
        $legacySortMap = [
            'date_newest' => ['date', 'desc'],
            'date_oldest' => ['date', 'asc'],
            'time_earliest' => ['time', 'asc'],
            'time_latest' => ['time', 'desc'],
            'patient_az' => ['patient', 'asc'],
            'patient_za' => ['patient', 'desc'],
        ];
        if (! empty($validated['sort_by'])) {
            $sortBy = (string) $validated['sort_by'];
            $defaultDir = ($sortBy === 'date' && $filter === 'upcoming') ? 'asc' : ($sortBy === 'date' ? 'desc' : 'asc');
            $sortDir = (string) ($validated['sort_dir'] ?? $defaultDir);
        } elseif (! empty($validated['sort']) && isset($legacySortMap[$validated['sort']])) {
            [$sortBy, $sortDir] = $legacySortMap[$validated['sort']];
        } else {
            $sortBy = 'date';
            $sortDir = $filter === 'upcoming' ? 'asc' : 'desc';
        }
        $sqlDir = $sortDir === 'desc' ? 'DESC' : 'ASC';

        $perPage = (int) ($validated['per_page'] ?? 20);
        $filteredQuery
            ->select('appointments.*')
            ->with([
                'patient',
                'dentist',
                'branch',
                'visits' => fn ($q) => $q->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->with('treatingDoctor')
                    ->orderByDesc('id'),
            ]);

        $openTimeOrderExpr = "CASE WHEN appointments.scheduling_type = 'open_time' OR appointments.scheduled_start_at IS NULL THEN 1 ELSE 0 END ASC";
        $timeExpr = 'TIME(appointments.scheduled_start_at)';

        if ($sortBy === 'date') {
            $filteredQuery
                ->orderBy('appointments.appointment_day', $sqlDir)
                ->orderByRaw($openTimeOrderExpr)
                ->orderByRaw("{$timeExpr} {$sqlDir}")
                ->orderBy('appointments.id', $sqlDir);
        } elseif ($sortBy === 'time') {
            $filteredQuery
                ->orderByRaw($openTimeOrderExpr)
                ->orderByRaw("{$timeExpr} {$sqlDir}")
                ->orderBy('appointments.appointment_day', $sqlDir)
                ->orderBy('appointments.id', $sqlDir);
        } elseif ($sortBy === 'patient') {
            $filteredQuery
                ->leftJoin('patients as sort_patients', 'sort_patients.id', '=', 'appointments.patient_id')
                ->orderByRaw("LOWER(COALESCE(sort_patients.last_name, '')) {$sqlDir}")
                ->orderByRaw("LOWER(COALESCE(sort_patients.first_name, '')) {$sqlDir}")
                ->orderBy('appointments.appointment_day', 'desc')
                ->orderByRaw($openTimeOrderExpr)
                ->orderByRaw("{$timeExpr} DESC")
                ->orderBy('appointments.id', 'desc');
        } elseif ($sortBy === 'status') {
            $statusRankExpr = "CASE appointments.status
                WHEN 'in_progress' THEN 1
                WHEN 'in_treatment' THEN 1
                WHEN 'in_chair' THEN 1
                WHEN 'started' THEN 1
                WHEN 'checked_in' THEN 2
                WHEN 'waiting' THEN 2
                WHEN 'arrived' THEN 2
                WHEN 'seated' THEN 2
                WHEN 'confirmed' THEN 3
                WHEN 'pending_confirmation' THEN 4
                WHEN 'pending' THEN 4
                WHEN 'scheduled' THEN 4
                WHEN 'needs_reschedule' THEN 5
                WHEN 'reschedule' THEN 5
                WHEN 'completed' THEN 6
                WHEN 'no_show' THEN 7
                WHEN 'cancelled' THEN 8
                WHEN 'transferred' THEN 9
                ELSE 99 END";
            $filteredQuery
                ->orderByRaw("{$statusRankExpr} {$sqlDir}")
                ->orderBy('appointments.appointment_day', 'desc')
                ->orderByRaw($openTimeOrderExpr)
                ->orderByRaw("{$timeExpr} DESC")
                ->orderBy('appointments.id', 'desc');
        } elseif ($sortBy === 'doctor') {
            $filteredQuery
                ->leftJoin('users as sort_dentists', 'sort_dentists.id', '=', 'appointments.dentist_user_id')
                ->orderByRaw("LOWER(COALESCE(sort_dentists.first_name, '')) {$sqlDir}")
                ->orderByRaw("LOWER(COALESCE(sort_dentists.last_name, '')) {$sqlDir}")
                ->orderBy('appointments.appointment_day', 'desc')
                ->orderByRaw($openTimeOrderExpr)
                ->orderByRaw("{$timeExpr} DESC")
                ->orderBy('appointments.id', 'desc');
        }

        $paginator = $filteredQuery->paginate($perPage);

        $dentistIds = collect($paginator->items())
            ->pluck('dentist_user_id')
            ->filter()
            ->unique()
            ->values()
            ->all();

        $dentistProfiles = empty($dentistIds)
            ? collect()
            : DentistProfile::where('tenant_id', $tenantId)
                ->whereIn('user_id', $dentistIds)
                ->get(['user_id', 'specialization', 'queue_status'])
                ->keyBy('user_id');

        $cryptoService = app(\App\Domains\Patient\Services\PatientCryptoService::class);
        $selectedPatientPayload = null;
        if ($patient !== null) {
            $selectedPatientDisplayName = trim(preg_replace('/\s+/', ' ', "{$patient->last_name}, {$patient->first_name} {$patient->middle_name}") ?? '');
            $selectedPatientPayload = [
                'id' => (int) $patient->id,
                'chart_number' => $patient->chart_number,
                'name' => $selectedPatientDisplayName,
                'masked_phone' => $this->formatMaskedPhone($cryptoService, $patient->phone_ciphertext),
            ];
        }

        $items = collect($paginator->items())->map(function (Appointment $appt) use (
            $dentistProfiles,
            $patient,
            $todayDate,
            $nextUpcomingId,
            $terminalOrNonUpcoming
        ) {
            $rowPatient = $patient ?? $appt->patient;
            $rowPatientDisplayName = $rowPatient
                ? trim(preg_replace('/\s+/', ' ', "{$rowPatient->last_name}, {$rowPatient->first_name} {$rowPatient->middle_name}") ?? '')
                : 'Unknown Patient';
            $dentistProfile = $dentistProfiles->get((int) $appt->dentist_user_id);
            $dentistName = User::formatDoctorName($appt->dentist, 'Assigned Dentist');
            $latestVisit = $appt->visits->first();
            $attendingDoctorName = ($latestVisit && $latestVisit->treatingDoctor && (int) $latestVisit->treating_doctor_id !== (int) $appt->dentist_user_id)
                ? User::formatDoctorName($latestVisit->treatingDoctor)
                : null;
            $isOpenTime = $appt->scheduling_type === 'open_time';
            $dayStr = $appt->appointment_day?->format('Y-m-d') ?? substr((string) $appt->scheduled_start_at, 0, 10);
            $timeLabel = $isOpenTime
                ? 'Open Time'
                : ($appt->scheduled_start_at
                    ? ($appt->scheduled_start_at->format('h:i A').($appt->scheduled_end_at ? ' – '.$appt->scheduled_end_at->format('h:i A') : ''))
                    : 'Scheduled');
            $isUpcoming = ! in_array((string) $appt->status, $terminalOrNonUpcoming, true) && $dayStr >= $todayDate;

            return [
                'id' => (int) $appt->id,
                'patient_id' => (int) $appt->patient_id,
                'patient_name' => $rowPatientDisplayName,
                'patient_chart_number' => $rowPatient?->chart_number,
                'dentist_user_id' => (int) $appt->dentist_user_id,
                'dentist_name' => $dentistName,
                'attending_doctor_name' => $attendingDoctorName,
                'dentist_specialization' => $dentistProfile->specialization ?? 'General Dentistry',
                'dentist_queue_status' => $dentistProfile->queue_status ?? 'available',
                'branch_id' => (int) $appt->branch_id,
                'branch_name' => (string) ($appt->branch?->name ?? 'Main Clinic'),
                'scheduling_type' => (string) $appt->scheduling_type,
                'purpose' => $appt->purpose,
                'appointment_day' => $dayStr,
                'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                'duration_minutes' => $appt->getDurationMinutesResolved(),
                'time_label' => $timeLabel,
                'status' => (string) $appt->status,
                'revision' => (int) ($appt->revision ?? 1),
                'notes' => $appt->notes,
                'cancellation_reason' => $appt->cancellation_reason,
                'is_upcoming' => $isUpcoming,
                'is_next_upcoming' => $nextUpcomingId !== null && (int) $appt->id === (int) $nextUpcomingId,
            ];
        })->values()->all();

        return response()->json([
            'success' => true,
            'patient' => $selectedPatientPayload,
            'counts' => $counts,
            'sort_by' => $sortBy,
            'sort_dir' => $sortDir,
            'next_upcoming_appointment_id' => $nextUpcomingId !== null ? (int) $nextUpcomingId : null,
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    private function scopePatientQueryToAuthorizedBranches($query, int $tenantId, BranchContext $branchContext, int $branchId): void
    {
        if (! $branchContext->isOrgAdminBypass() && $branchId > 0) {
            $query->whereHas('branchAssignments', function ($ba) use ($tenantId, $branchId) {
                $ba->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId);
            });
        }
    }

    private function resolveAuthorizedBranchId(?User $user, int $tenantId, BranchContext $branchContext, ?int $requestedBranchId): int
    {
        $activeBranchId = (int) $branchContext->getBranchId();
        if (! $requestedBranchId || $requestedBranchId === $activeBranchId) {
            return $activeBranchId;
        }

        $branchExists = Branch::where('tenant_id', $tenantId)->where('id', $requestedBranchId)->where('status', 'active')->exists();
        if (! $branchExists) {
            abort(404, 'Branch not found.');
        }

        if ($branchContext->isOrgAdminBypass()) {
            return $requestedBranchId;
        }

        if ($user && \App\Models\BranchMembership::where('tenant_id', $tenantId)->where('branch_id', $requestedBranchId)->where('user_id', $user->id)->where('status', 'active')->exists()) {
            return $requestedBranchId;
        }

        abort(403, 'BRANCH_ACCESS_DENIED: Not authorized to view or manage appointments in the requested branch.');
    }

    /**
     * @return list<array{id: int, name: string, timezone: string, max_appointments_per_hour: int, default_appointment_duration_minutes: int, booking_interval_minutes: int, min_advance_booking_minutes: int, max_booking_horizon_days: int, blocked_dates: array}>
     */
    private function getAuthorizedBranchesList(?User $user, int $tenantId, BranchContext $branchContext, int $activeBranchId): array
    {
        $query = Branch::where('tenant_id', $tenantId)->where('status', 'active')->orderBy('name');
        if (! $branchContext->isOrgAdminBypass()) {
            $memberBranchIds = $user
                ? \App\Models\BranchMembership::where('tenant_id', $tenantId)->where('user_id', $user->id)->where('status', 'active')->pluck('branch_id')->all()
                : [$activeBranchId];
            if (! in_array($activeBranchId, $memberBranchIds, true)) {
                $memberBranchIds[] = $activeBranchId;
            }
            $query->whereIn('id', $memberBranchIds);
        }

        return $query->get()->map(fn (Branch $b) => [
            'id' => (int) $b->id,
            'name' => $b->name,
            'timezone' => $b->getTimezone(),
            'max_appointments_per_hour' => $b->getMaxAppointmentsPerHour(),
            'default_appointment_duration_minutes' => $b->getDefaultAppointmentDurationMinutes(),
            'booking_interval_minutes' => $b->getBookingIntervalMinutes(),
            'min_advance_booking_minutes' => $b->getMinAdvanceBookingMinutes(),
            'max_booking_horizon_days' => $b->getMaxBookingHorizonDays(),
            'blocked_dates' => $b->getNormalizedBlockedDates(),
        ])->values()->all();
    }

    private function formatMaskedPhone(\App\Domains\Patient\Services\PatientCryptoService $cryptoService, ?string $ciphertext): ?string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return null;
        }
        try {
            $decrypted = $cryptoService->decryptPhone($ciphertext);
            if (! $decrypted) {
                return null;
            }
            if (str_starts_with($decrypted, '+63') && strlen($decrypted) === 13) {
                return '+63 '.substr($decrypted, 3, 3).' *** **'.substr($decrypted, -2);
            }

            return strlen($decrypted) >= 7 ? substr($decrypted, 0, 4).' *** '.substr($decrypted, -2) : '***';
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Live booked patient count badge and duplicate-booking signal for a chosen day.
     */
    public function dayCount(Request $request): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $user = $request->user();
        $canView = $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.create', $tenantContext, $branchContext);

        if (! $canView) {
            return response()->json(['success' => false, 'message' => 'Unauthorized.'], 403);
        }

        $date = trim((string) $request->input('date', ''));
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return response()->json(['success' => false, 'message' => 'Invalid date parameter.'], 422);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $dentistUserId = (int) $request->input('dentist_user_id', 0);
        $patientId = (int) $request->input('patient_id', 0);
        $excludeAppointmentId = (int) $request->input('exclude_appointment_id', 0);

        $baseQuery = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->active()
            ->where('appointment_day', $date);

        if ($excludeAppointmentId > 0) {
            $baseQuery->where('id', '!=', $excludeAppointmentId);
        }

        $totalDayCount = (clone $baseQuery)->count();
        $dentistDayCount = $dentistUserId > 0
            ? (clone $baseQuery)->where('dentist_user_id', $dentistUserId)->count()
            : $totalDayCount;
        $patientSameDayCount = $patientId > 0
            ? (clone $baseQuery)->where('patient_id', $patientId)->count()
            : 0;

        return response()->json([
            'success' => true,
            'date' => $date,
            'total_day_count' => $totalDayCount,
            'dentist_day_count' => $dentistDayCount,
            'patient_same_day_count' => $patientSameDayCount,
            'has_patient_same_day' => $patientSameDayCount > 0,
        ]);
    }

    /**
     * Appointment-scoped billing summary for Quick View (returns graceful 200 notice when plan lacks billing).
     */
    public function billingSummary(Request $request, string $appointment): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

        $canViewAppt = $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'appointments.create', $tenantContext, $branchContext);

        if (! $canViewAppt) {
            return response()->json(['success' => false, 'message' => 'Unauthorized.'], 403);
        }

        $appt = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->find((int) $appointment);

        if (! $appt) {
            return response()->json(['success' => false, 'error' => 'APPOINTMENT_NOT_FOUND', 'message' => 'Appointment not found.'], 404);
        }

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $hasBillingPlan = $effectiveAccess->hasFeature('clinic_billing') || $effectiveAccess->hasFeature('billing');

        $hasBillingCap = $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'billing.process_payment', $tenantContext, $branchContext);

        if (! $hasBillingPlan || ! $hasBillingCap) {
            return response()->json([
                'success' => true,
                'can_view_billing' => false,
                'restriction_reason' => ! $hasBillingPlan ? 'PLAN_UPGRADE_REQUIRED' : 'UNAUTHORIZED_BILLING_VIEW',
                'message' => ! $hasBillingPlan
                    ? 'Clinical invoicing and billing ledger summaries require a Pro subscription plan.'
                    : 'Your role does not include permission to inspect clinic billing ledgers.',
            ]);
        }

        $visit = PatientVisit::where('tenant_id', $tenantId)
            ->where('appointment_id', $appt->id)
            ->orderByDesc('id')
            ->first();

        $invoices = Invoice::where('tenant_id', $tenantId)
            ->where(function ($q) use ($appt, $visit) {
                $q->where('appointment_id', $appt->id);
                if ($visit) {
                    $q->orWhere('visit_id', $visit->id);
                }
            })
            ->orderByDesc('id')
            ->get();

        $activeInvoices = $invoices->filter(fn (Invoice $inv) => ! in_array((string) $inv->invoice_status, ['void', 'voided'], true));

        $ledgerRows = $visit
            ? VisitTreatmentLedger::where('tenant_id', $tenantId)
                ->where('visit_id', $visit->id)
                ->where('is_deleted', false)
                ->get(['status', 'fee', 'discount_amount', 'paid_amount'])
                ->filter(fn ($r) => strtolower(trim((string) ($r->status ?? ''))) !== 'cancelled')
            : collect();

        $ledgerTotal = (float) $ledgerRows->sum(fn ($r) => max(0.0, (float) $r->fee - min((float) $r->fee, max(0.0, (float) $r->discount_amount))));
        $ledgerPaid = (float) $ledgerRows->sum('paid_amount');

        $activeClinicalInvoices = $activeInvoices->filter(fn (Invoice $inv) => ! $inv->items()->where('source_type', 'package')->exists() || $inv->items()->where('source_type', 'service')->exists());
        if ($activeClinicalInvoices->isNotEmpty()) {
            $treatmentTotal = round((float) $activeClinicalInvoices->sum('total_amount'), 2);
            $paidAmount = round((float) $activeClinicalInvoices->sum('amount_paid'), 2);
            $balanceDue = round((float) $activeClinicalInvoices->sum('balance_due'), 2);
        } else {
            $treatmentTotal = round($ledgerTotal, 2);
            $paidAmount = round($ledgerPaid, 2);
            $balanceDue = round(max(0.0, $ledgerTotal - $ledgerPaid), 2);
        }

        $patientFinancialSummary = app(\App\Domains\Billing\Services\PatientFinancialSummaryService::class)
            ->forPatient($tenantId, (int) $appt->patient_id);
        $patientRunningBalance = (float) ($patientFinancialSummary['total_outstanding'] ?? 0.0);

        return response()->json([
            'success' => true,
            'can_view_billing' => true,
            'visit_id' => $visit?->id,
            'summary' => [
                'treatment_total' => $treatmentTotal,
                'paid_amount' => $paidAmount,
                'balance_due' => $balanceDue,
            ],
            'patient_running_balance' => $patientRunningBalance,
            'invoices' => $activeInvoices->values()->map(fn (Invoice $inv) => [
                'id' => (int) $inv->id,
                'invoice_number' => $inv->invoice_number,
                'invoice_status' => $inv->invoice_status,
                'payment_status' => $inv->payment_status,
                'total_amount' => round((float) $inv->total_amount, 2),
                'amount_paid' => round((float) $inv->amount_paid, 2),
                'balance_due' => round((float) $inv->balance_due, 2),
                'issued_at' => \App\Support\ClinicTimezone::formatInstant($inv->finalized_at ?? $inv->created_at, 'Y-m-d'),
            ])->values()->all(),
        ]);
    }

    /**
     * Direct doctor-initiated encounter start from an appointment in Calendar Quick View.
     */
    public function startVisit(
        Request $request,
        string $appointment,
        CheckInQueueTicketAction $checkInAction,
        CallQueuePatientAction $callAction,
        SecurityAuditService $auditService,
        CalendarChangePublisher $changePublisher
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            return response()->json(['success' => false, 'message' => 'Context missing.'], 403);
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();
        $branchId = $this->resolveAuthorizedBranchId(
            $user,
            $tenantId,
            $branchContext,
            $request->filled('branch_id') ? (int) $request->input('branch_id') : null
        );

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Your subscription is in Read-Only mode. Clinical encounters cannot be started.',
            ], 403);
        }

        ClinicalPlanGate::assertAllowed($effectiveAccess, true);

        $actorRole = $tenantContext->getRole() ?: $user->role;
        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? \App\Models\Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        if ((! $isSoloPracticeAdmin && $actorRole !== 'doctor') || ! $this->capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext)) {
            return response()->json([
                'success' => false,
                'error' => 'UNAUTHORIZED_CLINICAL_ENCOUNTER',
                'message' => 'Only verified treating doctors can start clinical encounters.',
            ], 403);
        }

        if ($isSoloPracticeAdmin) {
            $dentistProfile = DentistProfile::ensureSoloPracticeProfile($tenantId, (int) $user->id, $branchId);
        } else {
            $dentistProfile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->first();
        }

        if (! $dentistProfile || ! $dentistProfile->isVerified()) {
            return response()->json([
                'success' => false,
                'error' => 'UNVERIFIED_DENTIST',
                'message' => 'Your clinical credentials must be verified to start a clinical encounter.',
            ], 403);
        }

        $appt = Appointment::with(['patient', 'dentist'])
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->find((int) $appointment);

        if (! $appt) {
            return response()->json(['success' => false, 'error' => 'APPOINTMENT_NOT_FOUND', 'message' => 'Appointment not found in active branch.'], 404);
        }

        if (! $isSoloPracticeAdmin && (int) $appt->dentist_user_id !== (int) $user->id) {
            return response()->json([
                'success' => false,
                'error' => 'DENTIST_ASSIGNMENT_MISMATCH',
                'message' => 'Only the dentist assigned to this appointment can start its clinical visit.',
            ], 403);
        }

        if (in_array($appt->status, ['cancelled', 'no_show', 'completed'], true)) {
            return response()->json([
                'success' => false,
                'error' => 'APPOINTMENT_NOT_STARTABLE',
                'message' => 'Cancelled, no-show, or completed appointments cannot start a new clinical visit.',
            ], 422);
        }

        try {
            $visit = DB::transaction(function () use (
                $appt,
                $tenantId,
                $branchId,
                $user,
                $checkInAction,
                $callAction,
                $auditService,
                $changePublisher
            ): PatientVisit {
                $lockedAppt = Appointment::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->whereKey($appt->id)
                    ->lockForUpdate()
                    ->firstOrFail();

                $existingOpenVisit = PatientVisit::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('appointment_id', $lockedAppt->id)
                    ->where('status', 'open')
                    ->orderByDesc('id')
                    ->first();

                $preCallStatus = (string) $lockedAppt->status;

                if (! $existingOpenVisit) {
                    $ticket = QueueTicket::where('tenant_id', $tenantId)
                        ->where('branch_id', $branchId)
                        ->where('appointment_id', $lockedAppt->id)
                        ->whereIn('status', ['pending', 'waiting', 'current'])
                        ->orderByDesc('id')
                        ->lockForUpdate()
                        ->first();

                    if (! $ticket) {
                        $checkInResult = $checkInAction->execute([
                            'tenant_id' => $tenantId,
                            'branch_id' => $branchId,
                            'patient_id' => (int) $lockedAppt->patient_id,
                            'dentist_user_id' => (int) $lockedAppt->dentist_user_id,
                            'appointment_id' => (int) $lockedAppt->id,
                            'is_walk_in' => false,
                            'queue_type' => $lockedAppt->scheduling_type === 'open_time' ? 'open_time' : 'fixed_one_hour',
                        ], $user);
                        $ticket = $checkInResult['ticket'];
                    }

                    if ($ticket->status === 'current' && ! empty($ticket->visit_id)) {
                        if ((int) $ticket->dentist_user_id !== (int) $user->id) {
                            throw new \DomainException('Patient is currently seated with another dentist.');
                        }
                        $existingOpenVisit = PatientVisit::where('tenant_id', $tenantId)
                            ->where('id', (int) $ticket->visit_id)
                            ->first();
                    }

                    $preCallStatus = (string) $lockedAppt->status;

                if (! $existingOpenVisit) {
                        if ($ticket->status === 'current' && (int) $ticket->appointment_id !== (int) $lockedAppt->id) {
                            throw new \DomainException('Patient currently has another active in-chair queue session.');
                        }

                        if (in_array($ticket->status, ['pending', 'waiting'], true)) {
                            $ticket = $callAction->execute($ticket, (int) $user->id, $user);
                        }

                        if (! empty($ticket->visit_id)) {
                            $existingOpenVisit = PatientVisit::where('tenant_id', $tenantId)
                                ->where('id', (int) $ticket->visit_id)
                                ->first();
                        }
                    }
                }

                if (! $existingOpenVisit) {
                    throw new \DomainException('Unable to open clinical encounter for this appointment.');
                }

                $lockedAppt->refresh();
                $fromStatus = (string) $lockedAppt->status;
                if ($fromStatus !== 'seated') {
                    $newRevision = (int) $lockedAppt->revision + 1;
                    $lockedAppt->update([
                        'status' => 'seated',
                        'revision' => $newRevision,
                    ]);
                }

                if ($preCallStatus !== 'seated' && ! AppointmentStatusHistory::where('appointment_id', $lockedAppt->id)->where('to_status', 'seated')->where('reason_code', 'VISIT_STARTED')->exists()) {
                    $historyRevision = (int) $lockedAppt->revision;
                    AppointmentStatusHistory::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'appointment_id' => $lockedAppt->id,
                        'from_status' => $fromStatus !== 'seated' ? $fromStatus : $preCallStatus,
                        'to_status' => 'seated',
                        'actor_user_id' => $user->id,
                        'revision' => $historyRevision,
                        'reason_code' => 'VISIT_STARTED',
                        'notes' => 'Doctor initiated clinical encounter #'.$existingOpenVisit->id.' directly from calendar.',
                        'created_at' => now(),
                    ]);

                    $auditService->logSecurityEvent(
                        actorType: 'user',
                        actorId: $user->id,
                        action: 'appointment.visit_started',
                        tenantId: $tenantId,
                        resourceType: 'appointment',
                        resourceId: $lockedAppt->id,
                        context: [
                            'appointment_id' => $lockedAppt->id,
                            'visit_id' => $existingOpenVisit->id,
                            'tenant_id' => $tenantId,
                            'branch_id' => $branchId,
                            'from_status' => $fromStatus !== 'seated' ? $fromStatus : $preCallStatus,
                            'to_status' => 'seated',
                            'revision' => $historyRevision,
                        ]
                    );

                    $changePublisher->record(
                        tenantId: $tenantId,
                        branchId: $branchId,
                        changeType: CalendarChangePublisher::QUEUE_TICKET_CALLED,
                        appointmentId: (int) $lockedAppt->id,
                        revision: $historyRevision,
                        changeDate: $lockedAppt->appointment_day instanceof \DateTimeInterface
                            ? $lockedAppt->appointment_day->format('Y-m-d')
                            : (string) $lockedAppt->appointment_day,
                        dentistUserId: (int) $lockedAppt->dentist_user_id,
                        queueTicketId: $existingOpenVisit->queue_ticket_id ? (int) $existingOpenVisit->queue_ticket_id : null
                    );
                }

                return $existingOpenVisit;
            });
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => 'VISIT_START_REJECTED',
                'message' => $e->getMessage(),
            ], 422);
        }

        $appt->refresh()->loadMissing(['patient', 'dentist']);
        $patient = $appt->patient;
        $dentist = $appt->dentist;
        $isOpenTime = $appt->scheduling_type === 'open_time';

        return response()->json([
            'success' => true,
            'message' => 'Clinical encounter started successfully.',
            'visit_id' => (int) $visit->id,
            'redirect_url' => "/app/clinical/encounters/{$visit->id}",
            'appointment' => [
                'id' => (int) $appt->id,
                'patient_id' => (int) $appt->patient_id,
                'patient_name' => $patient ? trim("{$patient->last_name}, {$patient->first_name}") : 'Unknown Patient',
                'patient_chart_number' => $patient?->chart_number,
                'dentist_user_id' => (int) $appt->dentist_user_id,
                'dentist_name' => User::formatDoctorName($dentist, 'Assigned Dentist'),
                'dentist_specialization' => $dentistProfile->specialization ?? 'General Dentistry',
                'dentist_queue_status' => $dentistProfile->queue_status ?? 'available',
                'scheduling_type' => $appt->scheduling_type,
                'purpose' => $appt->purpose,
                'appointment_day' => $appt->appointment_day?->format('Y-m-d'),
                'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                'time_label' => $isOpenTime ? 'Open' : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Queue'),
                'status' => $appt->status,
                'revision' => (int) $appt->revision,
                'notes' => $appt->notes,
            ],
        ]);
    }
}
