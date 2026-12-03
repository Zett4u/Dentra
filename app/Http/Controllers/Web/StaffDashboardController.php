<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\QueueTicket;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class StaffDashboardController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver
    ) {}

    public function index(Request $request): Response|JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $user = $request->user();
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)
            ->resolveForTenant($tenantId);
        $isReadOnly = $effectiveAccess->isReadOnly();
        $canManageQueue = ! $isReadOnly && $this->capabilityResolver->can($user, 'queue.manage', $tenantContext, $branchContext);
        $canViewQueue = $this->capabilityResolver->can($user, 'queue.view', $tenantContext, $branchContext);

        $membership = $user->getActiveTenantMembership($tenantId);
        $branchMembership = $user->getActiveBranchMembership($tenantId, $branchId);
        $effectiveRole = $membership?->role ?? $tenantContext->getRole();
        $effectivePreset = $branchMembership?->operational_preset ?: $membership?->operational_preset;
        $isReceptionEligible = in_array($effectiveRole, ['staff', 'admin', 'org_owner', 'branch_admin'], true);

        if (! $canManageQueue && ! ($isReadOnly && $canViewQueue && $isReceptionEligible)) {
            abort(403, 'UNAUTHORIZED_RECEPTION: Reception & Queue access required.');
        }

        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->toDateString();

        // 1. Fetch Verified Branch Dentists with queue_status
        $dentists = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->join('branch_memberships', 'branch_memberships.user_id', '=', 'users.id')
            ->where('branch_memberships.branch_id', $branchId)
            ->where('branch_memberships.status', 'active')
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('dentist_profiles.verification_status', 'verified')
            ->where('dentist_profiles.status', 'active')
            ->select([
                'users.id',
                'users.first_name',
                'users.last_name',
                'dentist_profiles.specialization',
                'dentist_profiles.license_number',
                'dentist_profiles.queue_status',
                'dentist_profiles.chair_assignment',
            ])
            ->orderBy('users.first_name')
            ->get()
            ->map(function ($doc) {
                return [
                    'id' => (int) $doc->id,
                    'name' => User::formatDoctorName($doc),
                    'specialization' => $doc->specialization ?? 'General Dentistry',
                    'license_number' => $doc->license_number,
                    'queue_status' => $doc->queue_status ?? 'available',
                    'assigned_room' => $doc->chair_assignment ?: ('Room 0' . (($doc->id % 4) + 1)),
                ];
            });

        // 2. Fetch Today's Queue Tickets for Branch
        $queueTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->with(['patient', 'dentist', 'scheduledDentist'])
            ->orderByRaw("FIELD(status, 'current', 'seated', 'called', 'waiting', 'pending', 'done', 'cancelled')")
            ->orderBy('queue_number', 'asc')
            ->get()
            ->map(function (QueueTicket $qt) use ($timezone) {
                return [
                    'id' => (int) $qt->id,
                    'queue_code' => $qt->queue_code,
                    'queue_number' => (int) $qt->queue_number,
                    'status' => $qt->status,
                    'queue_type' => $qt->queue_type,
                    'is_walk_in' => (bool) $qt->is_walk_in,
                    'check_in_time' => \App\Support\ClinicTimezone::formatInstant($qt->check_in_time, 'h:i A', $timezone),
                    'called_at' => \App\Support\ClinicTimezone::formatInstant($qt->called_at, 'h:i A', $timezone),
                    'seated_at' => \App\Support\ClinicTimezone::formatInstant($qt->seated_at, 'h:i A', $timezone),
                    'started_at' => \App\Support\ClinicTimezone::formatInstant($qt->started_at, 'h:i A', $timezone),
                    'completed_time' => \App\Support\ClinicTimezone::formatInstant($qt->completed_time, 'h:i A', $timezone),
                    'patient_id' => (int) $qt->patient_id,
                    'patient_name' => $qt->patient ? trim("{$qt->patient->first_name} {$qt->patient->last_name}") : 'Unknown',
                    'patient_phone' => $qt->patient?->phone,
                    'chart_number' => $qt->patient?->chart_number,
                    'dentist_user_id' => $qt->dentist_user_id ? (int) $qt->dentist_user_id : null,
                    'dentist_name' => $qt->dentist ? User::formatDoctorName($qt->dentist) : 'Unassigned',
                    'scheduled_dentist_user_id' => $qt->scheduled_dentist_user_id ? (int) $qt->scheduled_dentist_user_id : null,
                    'scheduled_dentist_name' => $qt->scheduledDentist ? User::formatDoctorName($qt->scheduledDentist) : null,
                    'appointment_id' => $qt->appointment_id ? (int) $qt->appointment_id : null,
                    'walk_in_intake_id' => $qt->walk_in_intake_id ? (int) $qt->walk_in_intake_id : null,
                    'is_no_show' => $qt->status === 'cancelled' && (str_contains(strtolower((string) $qt->cancellation_reason), 'no-show') || str_contains(strtolower((string) $qt->cancellation_reason), 'no show')),
                    'notes' => $qt->notes,
                ];
            });

        // 3. Fetch Today's Appointments for Branch
        $appointments = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('appointment_day', $today)
            ->with(['patient', 'dentist', 'queueTickets'])
            ->orderBy('scheduled_start_at', 'asc')
            ->get()
            ->map(function (Appointment $appt) {
                $activeTicket = $appt->queueTickets
                    ->whereIn('status', ['waiting', 'called', 'seated', 'current', 'pending'])
                    ->first();

                return [
                    'id' => (int) $appt->id,
                    'scheduling_type' => $appt->scheduling_type,
                    'scheduled_start_at' => $appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : null,
                    'scheduled_end_at' => $appt->scheduled_end_at ? $appt->scheduled_end_at->format('h:i A') : null,
                    'time_display' => $appt->scheduling_type === 'open_time'
                        ? 'Open Time (Anytime)'
                        : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A').' - '.($appt->scheduled_end_at ? $appt->scheduled_end_at->format('h:i A') : '') : 'Flexible'),
                    'status' => $appt->status,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $appt->patient ? trim("{$appt->patient->first_name} {$appt->patient->last_name}") : 'Unknown',
                    'patient_phone' => $appt->patient?->phone,
                    'chart_number' => $appt->patient?->chart_number,
                    'dentist_user_id' => (int) $appt->dentist_user_id,
                    'dentist_name' => $appt->dentist ? User::formatDoctorName($appt->dentist, 'Unknown') : 'Unknown',
                    'has_active_ticket' => (bool) $activeTicket,
                    'active_ticket_code' => $activeTicket?->queue_code,
                    'active_ticket_id' => $activeTicket?->id,
                ];
            });

        $patientIdsForResched = $appointments
            ->filter(fn ($a) => in_array($a['status'], ['no_show', 'cancelled', 'needs_reschedule'], true))
            ->pluck('patient_id')
            ->merge(
                $queueTickets
                    ->filter(fn ($qt) => ! empty($qt['is_no_show']) || $qt['status'] === 'cancelled')
                    ->pluck('patient_id')
            )
            ->unique()
            ->values();

        if ($patientIdsForResched->isNotEmpty()) {
            $reschedByPatient = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereIn('patient_id', $patientIdsForResched)
                ->where('status', 'needs_reschedule')
                ->where('appointment_day', '>=', $today)
                ->orderByDesc('id')
                ->get(['id', 'patient_id', 'appointment_day'])
                ->unique('patient_id')
                ->keyBy('patient_id');

            $appointments = $appointments->map(function ($row) use ($reschedByPatient) {
                $resched = $reschedByPatient->get($row['patient_id']);
                if ($resched && in_array($row['status'], ['no_show', 'cancelled', 'needs_reschedule'], true)) {
                    $row['status'] = 'needs_reschedule';
                    $row['rescheduled_day'] = $resched->appointment_day?->format('Y-m-d');
                }
                return $row;
            });

            $queueTickets = $queueTickets->map(function ($qt) use ($reschedByPatient) {
                $resched = $reschedByPatient->get($qt['patient_id']);
                if ($resched && (! empty($qt['is_no_show']) || $qt['status'] === 'cancelled')) {
                    $qt['rescheduled_day'] = $resched->appointment_day?->format('Y-m-d');
                }
                return $qt;
            });
        }

        // 4. Fetch Pending Walk-Ins (both unassigned queue tickets and pending walk_in_intakes)
        $unassignedQueueTickets = $queueTickets->where('dentist_user_id', null)->whereIn('status', ['pending', 'waiting'])->values();

        $pendingIntakes = WalkInIntake::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('arrival_day', $today)
            ->where('intake_status', 'pending_intake')
            ->with(['patient', 'preferredDentist'])
            ->orderBy('arrived_at', 'asc')
            ->get()
            ->map(function (WalkInIntake $intake) {
                return [
                    'id' => (int) $intake->id,
                    'patient_id' => (int) $intake->patient_id,
                    'patient_name' => $intake->patient ? trim("{$intake->patient->first_name} {$intake->patient->last_name}") : 'Unknown',
                    'patient_phone' => $intake->patient?->phone,
                    'chart_number' => $intake->patient?->chart_number,
                    'preferred_dentist_user_id' => $intake->preferred_dentist_user_id ? (int) $intake->preferred_dentist_user_id : null,
                    'preferred_dentist_name' => $intake->preferredDentist ? User::formatDoctorName($intake->preferredDentist) : null,
                    'arrived_at' => $intake->arrived_at ? $intake->arrived_at->format('h:i A') : null,
                    'notes' => $intake->notes,
                ];
            });

        // 5. Calculate KPI Metrics (includes assigned 'waiting', 'called', 'seated', and unassigned 'pending' lobby tickets)
        $waitingCount = $queueTickets->whereIn('status', ['waiting', 'pending', 'called', 'seated'])->count();
        $currentCount = $queueTickets->where('status', 'current')->count();
        $confirmedCount = $appointments->whereIn('status', ['confirmed', 'checked_in'])->count();
        $doneCount = $queueTickets->where('status', 'done')->count();

        $patientOptionsQuery = Patient::where('tenant_id', $tenantId)
            ->where('status', 'active');

        if (! $branchContext->isOrgAdminBypass() && $branchId > 0) {
            $patientOptionsQuery->whereHas('branchAssignments', function ($sub) use ($tenantId, $branchId) {
                $sub->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId);
            });
        }

        $patientOptions = $patientOptionsQuery
            ->orderBy('first_name', 'asc')
            ->limit(100)
            ->get()
            ->map(function (Patient $p) {
                return [
                    'id' => (int) $p->id,
                    'name' => trim("{$p->first_name} {$p->last_name}"),
                    'chart_number' => $p->chart_number,
                ];
            });

        $payload = [
            'metrics' => [
                'waiting' => $waitingCount,
                'current' => $currentCount,
                'confirmed' => $confirmedCount,
                'done' => $doneCount,
                'waiting_patients' => $waitingCount,
                'appointments_today' => $appointments->count(),
                'walkins_today' => $queueTickets->where('is_walk_in', true)->count() + $pendingIntakes->count(),
                'available_dentists' => $dentists->where('queue_status', 'available')->count(),
            ],
            'queueTickets' => $queueTickets,
            'appointments' => $appointments,
            'pendingWalkIns' => [
                'unassignedTickets' => $unassignedQueueTickets,
                'pendingIntakes' => $pendingIntakes,
            ],
            'dentists' => $dentists,
            'patientOptions' => $patientOptions,
            'branch' => [
                'id' => $branchId,
                'name' => $branch?->name ?? 'Primary Branch',
            ],
            'currentDate' => $today,
            'isReadOnly' => $isReadOnly,
            'canManageQueue' => $canManageQueue,
        ];

        if ($request->wantsJson()) {
            return response()->json(array_merge(['success' => true], $payload));
        }

        unset($payload['branch']);

        return Inertia::render('Staff/Dashboard', $payload);
    }
}
