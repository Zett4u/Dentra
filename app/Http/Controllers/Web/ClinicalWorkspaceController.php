<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Http\Controllers\Controller;
use App\Models\ClinicalNote;
use App\Models\ClinicalNoteAmendment;
use App\Models\Invoice;
use App\Models\PatientVisit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ClinicalWorkspaceController extends Controller
{
    public function __construct(
        private readonly InitializeClinicalEncounterAction $initializeEncounterAction
    ) {}

    /**
     * Display the clinical workspace encounter for a patient visit.
     */
    public function show(Request $request, int $visit): Response|JsonResponse
    {
        $actor = $request->user();
        $encounter = $this->initializeEncounterAction->execute($visit, $actor);

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'encounter' => $encounter,
            ]);
        }

        return Inertia::render('Clinical/Workspace', [
            'encounter' => $encounter,
        ]);
    }

    /**
     * Auto-save or update SOAP clinical notes for an open visit.
     */
    public function saveNotes(Request $request, int $visit): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertClinicalWriteAllowed($tenantId);
        $actor = $request->user();
        $validated = $request->validate([
            'subjective' => ['nullable', 'string'],
            'objective' => ['nullable', 'string'],
            'assessment' => ['nullable', 'string'],
            'plan' => ['nullable', 'string'],
            'version' => ['nullable', 'integer'],
        ]);

        $note = ClinicalNote::where('visit_id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $note) {
            throw new NotFoundHttpException('Clinical note not found for this encounter.');
        }

        if ($note->is_locked) {
            return response()->json([
                'success' => false,
                'message' => 'This clinical note is finalized and locked. Please append an amendment.',
            ], 422);
        }

        // Optimistic locking check
        if (isset($validated['version']) && (int) $validated['version'] !== (int) $note->version) {
            throw new ConflictHttpException('The clinical note was modified by another session. Please reload to avoid overwriting changes.');
        }

        DB::transaction(function () use ($note, $validated, $actor) {
            $note->fill([
                'subjective' => $validated['subjective'] ?? $note->subjective,
                'objective' => $validated['objective'] ?? $note->objective,
                'assessment' => $validated['assessment'] ?? $note->assessment,
                'plan' => $validated['plan'] ?? $note->plan,
                'doctor_id' => $actor->id,
                'version' => $note->version + 1,
            ]);
            $note->save();
        });

        return response()->json([
            'success' => true,
            'message' => 'Clinical notes saved successfully.',
            'version' => $note->version,
            'updated_at' => $note->updated_at?->toIso8601String(),
        ]);
    }

    /**
     * Append an immutable amendment to a finalized or locked clinical note.
     */
    public function addAmendment(Request $request, int $visit): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertClinicalWriteAllowed($tenantId);
        $actor = $request->user();
        $validated = $request->validate([
            'amendment_text' => ['required', 'string', 'min:3', 'max:5000'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);

        $note = ClinicalNote::where('visit_id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        $amendment = DB::transaction(function () use ($note, $actor, $validated) {
            return ClinicalNoteAmendment::create([
                'tenant_id' => $note->tenant_id,
                'clinical_note_id' => $note->id,
                'doctor_id' => $actor->id,
                'amendment_text' => $validated['amendment_text'],
                'reason' => $validated['reason'],
                'signed_at' => now(),
            ]);
        });

        return response()->json([
            'success' => true,
            'message' => 'Clinical note amendment appended and signed.',
            'amendment' => [
                'id' => $amendment->id,
                'amendment_text' => $amendment->amendment_text,
                'reason' => $amendment->reason,
                'signed_at' => $amendment->signed_at->toIso8601String(),
                'doctor_name' => $actor->name,
            ],
        ]);
    }

    /**
     * Complete the clinical visit encounter, release chair, record follow-up decision,
     * and calculate receipt/outstanding balance (Manual pp. 89–95).
     */
    public function complete(
        Request $request,
        int $visit,
        CompleteClinicalEncounterAction $action
    ): JsonResponse {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertClinicalWriteAllowed($tenantId);
        $actor = $request->user();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        $validated = $request->validate([
            'follow_up_decision' => ['required', 'string', 'in:none,scheduled,recall'],
            'follow_up_date' => ['nullable', 'date', 'after_or_equal:today'],
            'follow_up_time' => ['nullable', 'string', 'max:10'],
            'follow_up_scheduling_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time'],
            'follow_up_notes' => ['nullable', 'string', 'max:1000'],
            'follow_up_dentist_id' => ['nullable', 'integer'],
            'clinical_summary' => ['nullable', 'string', 'max:2000'],
            'payment_amount' => ['nullable', 'numeric', 'min:0'],
            'payment_method' => ['nullable', 'string', 'in:cash,card,gcash,bank_transfer,other'],
            'reference_number' => ['nullable', 'string', 'max:100'],
        ]);

        $result = $action->execute($patientVisit, $actor, $validated);

        return response()->json($result);
    }

    /**
     * Dispatch official payment receipt via email to registered patient.
     */
    public function sendReceipt(Request $request, int $visit): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertClinicalWriteAllowed($tenantId);
        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->with(['patient', 'treatingDoctor', 'tenant'])
            ->firstOrFail();

        $patient = $patientVisit->patient;
        $email = $patient?->email;

        if (! $email) {
            return response()->json([
                'success' => false,
                'message' => 'Patient has no email address on record.',
            ], 422);
        }

        $invoice = Invoice::where('visit_id', $patientVisit->id)
            ->where('tenant_id', $tenantId)
            ->first();

        \Illuminate\Support\Facades\Mail::to($email)->send(new \App\Mail\ClinicalReceiptMail($patientVisit, $invoice));

        return response()->json([
            'success' => true,
            'message' => "Official receipt successfully emailed to {$email}.",
        ]);
    }

    private function assertClinicalWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Clinical record modifications and email dispatches are disabled while the subscription is in read-only mode.');
        }
    }
}
