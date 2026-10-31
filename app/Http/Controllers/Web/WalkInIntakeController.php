<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\RegisterWalkInArrivalAction;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreWalkInIntakeRequest;
use App\Models\Branch;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WalkInIntakeController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver
    ) {}

    /**
     * Record a walk-in patient arrival at reception.
     */
    public function store(
        StoreWalkInIntakeRequest $request,
        RegisterWalkInArrivalAction $action
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $walkIn = $action->execute(
            $request->validated(),
            $request->user(),
            $tenantContext,
            $branchContext
        );

        $walkIn->loadMissing(['patient', 'preferredDentist', 'appointment']);
        $patient = $walkIn->patient;
        $dentist = $walkIn->preferredDentist;

        $patientName = $patient
            ? trim("{$patient->last_name}, {$patient->first_name}")
            : 'Patient';

        $dentistName = $dentist
            ? trim("Dr. {$dentist->first_name} {$dentist->last_name}")
            : null;

        return response()->json([
            'success' => true,
            'message' => 'Walk-in arrival registered successfully.',
            'walk_in' => [
                'id' => (int) $walkIn->id,
                'patient_id' => (int) $walkIn->patient_id,
                'patient_name' => $patientName,
                'patient_chart_number' => $patient?->chart_number,
                'preferred_dentist_user_id' => $walkIn->preferred_dentist_user_id ? (int) $walkIn->preferred_dentist_user_id : null,
                'preferred_dentist_name' => $dentistName,
                'appointment_id' => $walkIn->appointment_id ? (int) $walkIn->appointment_id : null,
                'arrival_day' => $walkIn->arrival_day?->format('Y-m-d'),
                'arrived_at' => $walkIn->arrived_at?->format('Y-m-d H:i:s'),
                'time_label' => $walkIn->arrived_at?->format('h:i A'),
                'intake_status' => $walkIn->intake_status,
                'source' => $walkIn->source,
                'notes' => $walkIn->notes,
            ],
        ], 201);
    }

    /**
     * Get list of today's walk-ins for the active branch.
     */
    public function today(Request $request): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $canView = $this->capabilityResolver->can($request->user(), 'appointments.view', $tenantContext, $branchContext);
        if (! $canView) {
            abort(403, 'UNAUTHORIZED');
        }

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->format('Y-m-d');

        $walkIns = WalkInIntake::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('arrival_day', $today)
            ->with(['patient', 'preferredDentist'])
            ->orderByDesc('arrived_at')
            ->get()
            ->map(fn ($w) => [
                'id' => (int) $w->id,
                'patient_id' => (int) $w->patient_id,
                'patient_name' => $w->patient ? trim("{$w->patient->last_name}, {$w->patient->first_name}") : 'Patient',
                'patient_chart_number' => $w->patient?->chart_number,
                'preferred_dentist_user_id' => $w->preferred_dentist_user_id ? (int) $w->preferred_dentist_user_id : null,
                'preferred_dentist_name' => $w->preferredDentist ? "Dr. {$w->preferredDentist->first_name} {$w->preferredDentist->last_name}" : null,
                'appointment_id' => $w->appointment_id ? (int) $w->appointment_id : null,
                'arrival_day' => $w->arrival_day?->format('Y-m-d'),
                'arrived_at' => $w->arrived_at?->format('Y-m-d H:i:s'),
                'time_label' => $w->arrived_at?->format('h:i A'),
                'intake_status' => $w->intake_status,
                'notes' => $w->notes,
            ]);

        return response()->json([
            'success' => true,
            'today' => $today,
            'count' => $walkIns->count(),
            'walk_ins' => $walkIns,
        ]);
    }
}
