<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Actions\RegisterPatientAction;
use App\Http\Controllers\Controller;
use App\Http\Requests\StorePatientRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;

class PatientRegistrationController extends Controller
{
    /**
     * Store a newly registered patient.
     * Enforces strict branch-scoped primary assignment, AES-256-GCM encryption,
     * immutable chart sequencing, and ISO 27001 / ASVS audit trail.
     */
    public function store(StorePatientRequest $request, RegisterPatientAction $action): RedirectResponse|JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();

        $patient = $action->execute(
            $request->validated(),
            $request->user(),
            $tenantContext,
            $branchContext
        );

        $nameParts = array_filter([
            $patient->last_name.',',
            $patient->first_name,
            $patient->middle_name,
            $patient->suffix,
        ]);
        $displayName = implode(' ', $nameParts);

        $flashPayload = [
            'id' => (int) $patient->id,
            'chart_number' => (string) $patient->chart_number,
            'first_name' => (string) $patient->first_name,
            'last_name' => (string) $patient->last_name,
            'display_name' => $displayName,
            'dob' => $patient->dob?->format('Y-m-d'),
            'gender' => (string) $patient->gender,
            'intake_source' => (string) $patient->intake_source,
            'created_at' => $patient->created_at?->toIso8601String(),
        ];

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "Patient {$displayName} registered successfully with Chart #{$patient->chart_number}.",
                'patient' => $flashPayload,
            ], 201);
        }

        return redirect()->back()->with([
            'success' => "Patient {$displayName} registered successfully with Chart #{$patient->chart_number}.",
            'registeredPatient' => $flashPayload,
        ]);
    }
}
