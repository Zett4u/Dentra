<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Clinical\Actions\GetPatientOdontogramAction;
use App\Domains\Clinical\Actions\SaveToothConditionAction;
use App\Http\Controllers\Controller;
use App\Models\PatientVisit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ClinicalOdontogramController extends Controller
{
    public function __construct(
        protected GetPatientOdontogramAction $getOdontogramAction,
        protected SaveToothConditionAction $saveToothConditionAction
    ) {}

    /**
     * Retrieve current 32-tooth odontogram state and historical findings.
     */
    public function show(Request $request, int $visit): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        $odontogram = $this->getOdontogramAction->execute($patientVisit->patient_id, $tenantId);

        return response()->json([
            'success'    => true,
            'odontogram' => $odontogram,
        ]);
    }

    /**
     * Record or update conditions for selected teeth.
     */
    public function store(Request $request, int $visit): JsonResponse
    {
        $request->validate([
            'tooth_numbers' => 'required|array|min:1',
            'tooth_numbers.*' => 'integer',
            'condition' => 'required|string',
            'surfaces' => 'nullable',
            'severity' => 'nullable|string|max:30',
            'notes' => 'nullable|string|max:1000',
        ]);

        $tenantId = (int) TenantContext::current()->getTenantId();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        $odontogram = $this->saveToothConditionAction->execute(
            $patientVisit->patient_id,
            $patientVisit->id,
            $request->user(),
            $request->all()
        );

        return response()->json([
            'success'    => true,
            'odontogram' => $odontogram,
            'message'    => 'Tooth condition recorded successfully.',
        ]);
    }

    /**
     * Clear / reset condition for selected teeth to healthy/sound.
     */
    public function clear(Request $request, int $visit): JsonResponse
    {
        $request->validate([
            'tooth_numbers' => 'required|array|min:1',
            'tooth_numbers.*' => 'integer',
        ]);

        $tenantId = (int) TenantContext::current()->getTenantId();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        $payload = [
            'tooth_numbers' => $request->input('tooth_numbers'),
            'condition'     => 'sound',
            'notes'         => 'Marked healthy/cleared',
        ];

        $odontogram = $this->saveToothConditionAction->execute(
            $patientVisit->patient_id,
            $patientVisit->id,
            $request->user(),
            $payload
        );

        return response()->json([
            'success'    => true,
            'odontogram' => $odontogram,
            'message'    => 'Selected teeth marked healthy.',
        ]);
    }
}

