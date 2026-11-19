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
     * Construct sanitized, zero-PHI public queue state.
     * ZERO PHI INVARIANT: No patient names, phone numbers, emails, chart numbers, or diagnoses.
     */
    private function buildQueueState(int $tenantId, int $branchId, ?string $clinicName, ?string $branchName): array
    {
        $branch = Branch::where('tenant_id', $tenantId)->find($branchId);
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->format('Y-m-d');

        // 1. Serving Tickets (Now Serving in Consultation Chairs)
        $servingTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->where('status', 'current')
            ->with(['dentist'])
            ->orderBy('started_at', 'desc')
            ->get()
            ->map(function (QueueTicket $t) {
                $docName = User::formatDoctorName($t->dentist, 'Attending Dentist');

                return [
                    'id' => (int) $t->id,
                    'queue_code' => $t->queue_code,
                    'queue_number' => (int) $t->queue_number,
                    'status' => 'current',
                    'dentist_name' => $docName,
                    'is_walk_in' => (bool) $t->is_walk_in,
                    'started_at' => $t->started_at ? $t->started_at->format('g:i A') : null,
                ];
            })
            ->values()
            ->toArray();

        // 2. Waiting Tickets (In Order of Queue Sequence)
        $waitingTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->where('status', 'waiting')
            ->with(['dentist'])
            ->orderBy('queue_number', 'asc')
            ->get()
            ->map(function (QueueTicket $t, int $index) {
                $docName = User::formatDoctorName($t->dentist, 'Any Available Doctor');

                return [
                    'id' => (int) $t->id,
                    'queue_code' => $t->queue_code,
                    'queue_number' => (int) $t->queue_number,
                    'position' => $index + 1,
                    'status' => 'waiting',
                    'dentist_name' => $docName,
                    'is_walk_in' => (bool) $t->is_walk_in,
                    'check_in_time' => $t->check_in_time ? $t->check_in_time->format('g:i A') : null,
                ];
            })
            ->values()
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
            'servingTickets' => $servingTickets,
            'waitingTickets' => $waitingTickets,
            'stats' => [
                'serving_count' => count($servingTickets),
                'waiting_count' => count($waitingTickets),
                'completed_count' => $completedCount,
            ],
        ];
    }
}
