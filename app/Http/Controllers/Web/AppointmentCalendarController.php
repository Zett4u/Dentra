<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreAppointmentRequest;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\User;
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

        // Selected dentist filter
        $selectedDentistId = (int) $request->input('dentist_id', $dentists[0]['id'] ?? 0);

        // 2. Fetch accessible patients for booking modal
        $patients = Patient::where('tenant_id', $tenantId)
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

        $monthParam = $request->input('month', now($timezone)->format('Y-m'));
        $startOfMonth = Carbon::parse($monthParam.'-01', $timezone)->startOfMonth()->format('Y-m-d 00:00:00');
        $endOfMonth = Carbon::parse($monthParam.'-01', $timezone)->endOfMonth()->format('Y-m-d 23:59:59');

        // 4. Appointments query
        $appointmentsQuery = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->active()
            ->whereBetween('scheduled_start_at', [$startOfMonth, $endOfMonth])
            ->with(['patient', 'dentist']);

        if ($selectedDentistId > 0) {
            $appointmentsQuery->where('dentist_user_id', $selectedDentistId);
        }

        $appointments = $appointmentsQuery->orderBy('scheduled_start_at')->get()->map(function ($appt) {
            $patient = $appt->patient;
            $dentist = $appt->dentist;

            $patientName = $patient
                ? trim("{$patient->last_name}, {$patient->first_name}")
                : 'Unknown Patient';

            $dentistName = $dentist
                ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
                : 'Assigned Dentist';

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
                'time_label' => $appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Queue',
                'status' => $appt->status,
                'notes' => $appt->notes,
            ];
        })->values()->all();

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
            'currentDate' => now($timezone)->format('Y-m-d'),
            'appointments' => $appointments,
            'canCreate' => $canCreate && ! $isReadOnly,
            'isReadOnly' => $isReadOnly,
        ]);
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

        if (! $dentistUserId || ! $appointmentDay) {
            return response()->json(['success' => false, 'message' => 'Missing dentist or date parameter.'], 422);
        }

        try {
            $data = $availabilityService->getAvailableSlots(
                (int) $tenantContext->getTenantId(),
                (int) $branchContext->getBranchId(),
                $dentistUserId,
                $appointmentDay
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
            return response()->json([
                'success' => true,
                'message' => 'Appointment created successfully.',
                'appointment' => [
                    'id' => (int) $appointment->id,
                    'patient_id' => (int) $appointment->patient_id,
                    'dentist_user_id' => (int) $appointment->dentist_user_id,
                    'appointment_day' => $appointment->appointment_day?->format('Y-m-d'),
                    'scheduled_start_at' => $appointment->scheduled_start_at?->format('Y-m-d H:i:s'),
                    'scheduled_end_at' => $appointment->scheduled_end_at?->format('Y-m-d H:i:s'),
                    'status' => $appointment->status,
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
}
