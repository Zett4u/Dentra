<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PublicQueueDisplayController extends Controller
{
    /**
     * Authenticated route for staff/clinic TV display: /app/queue/public-display
     */
    public function index(Request $request): Response|JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) BranchContext::current()->getBranchId();

        $tenant = Tenant::find($tenantId);
        $branch = Branch::find($branchId);

        $state = $this->buildQueueState($tenantId, $branchId, $tenant?->name, $branch?->name);

        if ($request->wantsJson()) {
            return response()->json(array_merge(['success' => true], $state));
        }

        return Inertia::render('Queue/PublicDisplay', $state);
    }

    /**
     * Public wall-mounted TV display (kiosk / waiting room monitor): /display/{tenantSlug}/{branchSlug}
     */
    public function display(string $tenantSlug, string $branchSlug, Request $request): Response|JsonResponse
    {
        $previousTenantContext = TenantContext::current();
        $previousBranchContext = BranchContext::current();

        try {
            $tenant = Tenant::where('slug', $tenantSlug)->where('status', 'active')->firstOrFail();

            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: (string) $tenant->slug,
                tenantName: (string) $tenant->name,
                status: (string) $tenant->status,
                userId: 0,
                role: 'public',
                timezone: (string) ($tenant->timezone ?? 'Asia/Manila'),
                currency: (string) ($tenant->currency ?? 'PHP'),
                tenant: $tenant
            ));

            $branch = Branch::where('tenant_id', $tenant->id)->where('slug', $branchSlug)->where('status', 'active')->firstOrFail();

            BranchContext::set(new BranchContext(
                branchId: (int) $branch->id,
                tenantId: (int) $tenant->id,
                branchName: (string) $branch->name,
                status: (string) $branch->status,
                userId: 0,
                role: 'public',
                isOrgAdminBypass: false,
                branch: $branch
            ));

            $state = $this->buildQueueState((int) $tenant->id, (int) $branch->id, $tenant->name, $branch->name);

            if ($request->wantsJson()) {
                return response()->json(array_merge(['success' => true], $state));
            }

            return Inertia::render('Queue/PublicDisplay', $state);
        } finally {
            if ($previousBranchContext !== null) {
                BranchContext::set($previousBranchContext);
            } else {
                BranchContext::clear();
            }

            if ($previousTenantContext !== null) {
                TenantContext::set($previousTenantContext);
            } else {
                TenantContext::clear();
            }
        }
    }

    /**
     * State endpoint for live JSON refresh / polling: /app/queue/public-display/state
     */
    public function state(Request $request): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) BranchContext::current()->getBranchId();

        $tenant = Tenant::find($tenantId);
        $branch = Branch::find($branchId);

        $state = $this->buildQueueState($tenantId, $branchId, $tenant?->name, $branch?->name);

        return response()->json(array_merge(['success' => true], $state));
    }

    /**
     * Public state endpoint for wall TV monitor refresh: /display/{tenantSlug}/{branchSlug}/state
     */
    public function publicState(string $tenantSlug, string $branchSlug): JsonResponse
    {
        $previousTenantContext = TenantContext::current();
        $previousBranchContext = BranchContext::current();

        try {
            $tenant = Tenant::where('slug', $tenantSlug)->where('status', 'active')->firstOrFail();

            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: (string) $tenant->slug,
                tenantName: (string) $tenant->name,
                status: (string) $tenant->status,
                userId: 0,
                role: 'public',
                timezone: (string) ($tenant->timezone ?? 'Asia/Manila'),
                currency: (string) ($tenant->currency ?? 'PHP'),
                tenant: $tenant
            ));

            $branch = Branch::where('tenant_id', $tenant->id)->where('slug', $branchSlug)->where('status', 'active')->firstOrFail();

            BranchContext::set(new BranchContext(
                branchId: (int) $branch->id,
                tenantId: (int) $tenant->id,
                branchName: (string) $branch->name,
                status: (string) $branch->status,
                userId: 0,
                role: 'public',
                isOrgAdminBypass: false,
                branch: $branch
            ));

            $state = $this->buildQueueState((int) $tenant->id, (int) $branch->id, $tenant->name, $branch->name);

            return response()->json(array_merge(['success' => true], $state));
        } finally {
            if ($previousBranchContext !== null) {
                BranchContext::set($previousBranchContext);
            } else {
                BranchContext::clear();
            }

            if ($previousTenantContext !== null) {
                TenantContext::set($previousTenantContext);
            } else {
                TenantContext::clear();
            }
        }
    }

    /**
     * Format patient name strictly for public display: LAST NAME, FIRST INITIAL
     * Example: SANTOS, J. / DELA CRUZ, M.
     * Prevents any full first names, ticket identifiers as names, or PHI leakage.
     */
    public static function formatPublicName(?string $lastName, ?string $firstName): string
    {
        $last = trim((string) $lastName);
        $first = trim((string) $firstName);

        if ($last === '' && $first === '') {
            return 'PATIENT';
        }
        if ($first === '') {
            return strtoupper($last);
        }
        if ($last === '') {
            return strtoupper($first);
        }

        $initial = mb_substr($first, 0, 1, 'UTF-8');
        return strtoupper($last) . ', ' . strtoupper($initial) . '.';
    }

    /**
     * Construct sanitized, zero-PHI public queue state.
     * ZERO PHI INVARIANT: No full patient names, phone numbers, emails, chart numbers, or diagnoses.
     * Only LAST NAME, FIRST INITIAL is broadcast.
     */
    private function buildQueueState(int $tenantId, int $branchId, ?string $clinicName, ?string $branchName): array
    {
        $branch = Branch::where('tenant_id', $tenantId)->find($branchId);
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->format('Y-m-d');

        // 1. Serving Tickets (Now Calling / Seated / In Consultation Chairs - Multi-Doctor Capable)
        $servingTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->whereIn('status', ['called', 'seated', 'current'])
            ->with(['dentist.dentistProfiles', 'patient'])
            ->orderByRaw("FIELD(status, 'called', 'seated', 'current')")
            ->orderBy('called_at', 'desc')
            ->orderBy('started_at', 'desc')
            ->get()
            ->map(function (QueueTicket $t) use ($tenantId, $timezone) {
                $docName = User::formatDoctorName($t->dentist, 'Attending Dentist');
                $patientPublicName = $t->patient
                    ? self::formatPublicName($t->patient->last_name, $t->patient->first_name)
                    : 'PATIENT';
                $chairOrRoom = $t->dentist?->dentistProfiles?->firstWhere('tenant_id', $tenantId)?->chair_assignment;
                $roomName = $chairOrRoom ?: ('Room 0' . (($t->dentist_user_id % 4) + 1));

                return [
                    'id' => (int) $t->id,
                    'queue_code' => $t->queue_code,
                    'queue_number' => (int) $t->queue_number,
                    'status' => $t->status,
                    'patient_name' => $patientPublicName,
                    'patient_public_name' => $patientPublicName,
                    'dentist_name' => $docName,
                    'room_name' => 'Consultation Room',
                    'instruction' => $t->status === 'called' ? 'NOW CALLING — PROCEED TO DESK' : 'PROCEED TO ROOM',
                    'is_walk_in' => (bool) $t->is_walk_in,
                    'started_at' => \App\Support\ClinicTimezone::formatInstant($t->started_at ?? $t->called_at, 'g:i A', $timezone),
                ];
            })
            ->values()
            ->toArray();

        // 2. Waiting Tickets (Strict Priority: Checked-in Appointments > Walk-Ins FIFO; includes assigned 'waiting' & unassigned 'pending')
        $allWaiting = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->whereIn('status', ['waiting', 'pending'])
            ->with(['dentist.dentistProfiles', 'scheduledDentist.dentistProfiles', 'patient', 'appointment'])
            ->orderByRaw('CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC')
            ->orderByRaw("
                CASE 
                    WHEN scheduled_start_at IS NOT NULL AND queue_type != 'open_time' THEN scheduled_start_at 
                    ELSE check_in_time 
                END ASC
            ")
            ->orderBy('check_in_time', 'asc')
            ->orderBy('queue_number', 'asc')
            ->get();

        // Format generic waiting tickets (backwards-compatible)
        $waitingTickets = $allWaiting
            ->map(function (QueueTicket $t, int $index) use ($timezone) {
                $assignedDoc = $t->scheduledDentist ?: $t->dentist;
                $docName = $assignedDoc ? User::formatDoctorName($assignedDoc) : 'Any Available Doctor';
                $patientPublicName = $t->patient
                    ? self::formatPublicName($t->patient->last_name, $t->patient->first_name)
                    : 'PATIENT';

                return [
                    'id' => (int) $t->id,
                    'queue_code' => $t->queue_code,
                    'queue_number' => (int) $t->queue_number,
                    'position' => $index + 1,
                    'status' => 'waiting',
                    'patient_name' => $patientPublicName,
                    'patient_public_name' => $patientPublicName,
                    'dentist_name' => $docName,
                    'is_walk_in' => (bool) $t->is_walk_in,
                    'appointment_time' => $t->appointment?->scheduled_start_at ? $t->appointment->scheduled_start_at->format('g:i A') : ($t->scheduled_start_at ? $t->scheduled_start_at->format('g:i A') : null),
                    'check_in_time' => \App\Support\ClinicTimezone::formatInstant($t->check_in_time, 'g:i A', $timezone),
                ];
            })
            ->values()
            ->toArray();

        // Separate Column 1: Appointed Tickets
        $appointedTickets = $allWaiting
            ->filter(fn (QueueTicket $t) => ! $t->is_walk_in)
            ->values()
            ->map(function (QueueTicket $t, int $index) use ($timezone) {
                $assignedDoc = $t->scheduledDentist ?: $t->dentist;
                $docName = $assignedDoc ? User::formatDoctorName($assignedDoc) : 'Any Available Doctor';
                $patientPublicName = $t->patient
                    ? self::formatPublicName($t->patient->last_name, $t->patient->first_name)
                    : 'PATIENT';

                return [
                    'id' => (int) $t->id,
                    'queue_code' => $t->queue_code,
                    'queue_number' => (int) $t->queue_number,
                    'position' => $index + 1,
                    'status' => 'waiting',
                    'patient_name' => $patientPublicName,
                    'patient_public_name' => $patientPublicName,
                    'dentist_name' => $docName,
                    'is_walk_in' => false,
                    'appointment_time' => $t->appointment?->scheduled_start_at ? $t->appointment->scheduled_start_at->format('g:i A') : ($t->scheduled_start_at ? $t->scheduled_start_at->format('g:i A') : null),
                    'check_in_time' => \App\Support\ClinicTimezone::formatInstant($t->check_in_time, 'g:i A', $timezone),
                ];
            })
            ->toArray();

        // Separate Column 2: Walk-In Tickets (FIFO)
        $walkInTickets = $allWaiting
            ->filter(fn (QueueTicket $t) => (bool) $t->is_walk_in)
            ->values()
            ->map(function (QueueTicket $t, int $index) use ($timezone) {
                $assignedDoc = $t->dentist ?: $t->scheduledDentist;
                $docName = $assignedDoc ? User::formatDoctorName($assignedDoc) : 'First Available Doctor';
                $patientPublicName = $t->patient
                    ? self::formatPublicName($t->patient->last_name, $t->patient->first_name)
                    : 'PATIENT';

                return [
                    'id' => (int) $t->id,
                    'queue_code' => $t->queue_code,
                    'queue_number' => (int) $t->queue_number,
                    'position' => $index + 1,
                    'status' => 'waiting',
                    'patient_name' => $patientPublicName,
                    'patient_public_name' => $patientPublicName,
                    'dentist_name' => $docName,
                    'is_walk_in' => true,
                    'appointment_time' => null,
                    'check_in_time' => \App\Support\ClinicTimezone::formatInstant($t->check_in_time, 'g:i A', $timezone),
                ];
            })
            ->toArray();

        $completedCount = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->where('status', 'done')
            ->count();

        return [
            'clinicName' => $clinicName ?? 'Dental Aesthetics Clinic',
            'branchName' => $branchName ?? 'Main Branch',
            'branchTimezone' => $timezone,
            'todayDate' => CarbonImmutable::now($timezone)->format('l, F j, Y'),
            'todayDateFormatted' => strtoupper(CarbonImmutable::now($timezone)->format('l, F j, Y')),
            'servingTickets' => $servingTickets,
            'waitingTickets' => $waitingTickets,
            'appointedTickets' => $appointedTickets,
            'walkInTickets' => $walkInTickets,
            'stats' => [
                'serving_count' => count($servingTickets),
                'waiting_count' => count($waitingTickets),
                'appointed_count' => count($appointedTickets),
                'walkin_count' => count($walkInTickets),
                'completed_count' => $completedCount,
            ],
        ];
    }
}
