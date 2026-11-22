<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\ClinicalNoteAmendment;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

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
     * Resolve and navigate to canonical clinical workspace encounter for a patient.
     * Ensures Patient Records and DCC entry points converge on the same visit encounter.
     */
    public function resolvePatientWorkspace(Request $request, int $patient): RedirectResponse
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

        $patientModel = Patient::where('id', $patient)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        // 1. Check for active open or in_progress visit
        $activeVisit = PatientVisit::where('tenant_id', $tenantId)
            ->where('patient_id', $patientModel->id)
            ->whereIn('status', ['open', 'checked_in', 'in_progress'])
            ->latest('id')
            ->first();

        if ($activeVisit) {
            return redirect()->route('app.clinical.encounters.show', ['visit' => $activeVisit->id]);
        }

        // 2. Check for latest completed visit
        $latestVisit = PatientVisit::where('tenant_id', $tenantId)
            ->where('patient_id', $patientModel->id)
            ->latest('id')
            ->first();

        if ($latestVisit) {
            return redirect()->route('app.clinical.encounters.show', ['visit' => $latestVisit->id]);
        }

        // 3. Create initial clinical encounter if zero visits exist
        $actor = $request->user();
        $newVisit = PatientVisit::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'patient_id' => $patientModel->id,
            'doctor_id' => $actor?->id,
            'treating_doctor_id' => $actor?->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => 'Clinical consultation',
        ]);

        return redirect()->route('app.clinical.encounters.show', ['visit' => $newVisit->id]);
    }

    /**
     * Auto-save, update, or clinically sign and lock SOAP clinical notes for an open visit.
     */
    public function saveNotes(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }
        $tenantId = (int) $tenantContext->getTenantId();
        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        $this->assertVerifiedClinicalDentist($request, $tenantId, $patientVisit);
        $actor = $request->user();

        $validated = $request->validate([
            'subjective' => ['nullable', 'string'],
            'objective' => ['nullable', 'string'],
            'assessment' => ['nullable', 'string'],
            'plan' => ['nullable', 'string'],
            'version' => ['nullable', 'integer'],
            'sign' => ['nullable', 'boolean'],
        ]);

        if ($patientVisit->status === 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'This encounter is already completed and locked. Please append an amendment.',
            ], 422);
        }

        $note = ClinicalNote::firstOrCreate(
            [
                'tenant_id' => $tenantId,
                'visit_id' => $patientVisit->id,
            ],
            [
                'branch_id' => $patientVisit->branch_id,
                'patient_id' => $patientVisit->patient_id,
                'doctor_id' => $actor->id,
                'subjective' => ($patientVisit->chief_complaint ?: $patientVisit->appointment?->purpose) ?? '',
                'objective' => '',
                'assessment' => '',
                'plan' => '',
                'is_locked' => false,
                'version' => 1,
            ]
        );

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

        $shouldSign = $request->boolean('sign');

        DB::transaction(function () use ($note, $validated, $actor, $shouldSign) {
            $attributes = [
                'subjective' => array_key_exists('subjective', $validated) ? ($validated['subjective'] ?? '') : $note->subjective,
                'objective' => array_key_exists('objective', $validated) ? ($validated['objective'] ?? '') : $note->objective,
                'assessment' => array_key_exists('assessment', $validated) ? ($validated['assessment'] ?? '') : $note->assessment,
                'plan' => array_key_exists('plan', $validated) ? ($validated['plan'] ?? '') : $note->plan,
                'doctor_id' => $actor->id,
                'version' => $note->version + 1,
            ];

            if ($shouldSign) {
                $attributes['is_locked'] = true;
                $attributes['locked_at'] = now();
                $attributes['locked_by'] = $actor->id;
            }

            $note->fill($attributes);
            $note->save();
        });

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: $shouldSign ? 'clinical_note.signed' : 'clinical_note.saved',
            tenantId: $tenantId,
            resourceType: 'clinical_note',
            resourceId: $note->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'is_locked' => (bool) $note->is_locked,
                'version' => (int) $note->version,
            ]
        );

        $dentistProfile = $note->is_locked ? $actor->getDentistProfile($tenantId) : null;

        return response()->json([
            'success' => true,
            'message' => $shouldSign ? 'Clinical note signed and locked.' : 'Clinical notes saved successfully.',
            'version' => $note->version,
            'is_locked' => (bool) $note->is_locked,
            'locked_at' => $note->locked_at?->toIso8601String(),
            'signed_by_name' => $note->is_locked ? User::formatDoctorName($actor) : null,
            'signed_by_license' => $note->is_locked ? $dentistProfile?->license_number : null,
            'updated_at' => $note->updated_at?->toIso8601String(),
        ]);
    }

    /**
     * Append an immutable amendment to a finalized or locked clinical note.
     */
    public function addAmendment(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }
        $tenantId = (int) $tenantContext->getTenantId();
        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        $this->assertVerifiedClinicalDentist($request, $tenantId, $patientVisit);
        $actor = $request->user();

        $validated = $request->validate([
            'amendment_text' => ['required', 'string', 'min:3', 'max:5000'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);

        $note = ClinicalNote::where('visit_id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        if (! $note->is_locked && $patientVisit->status !== 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Clinical note must be signed and locked before appending an amendment.',
            ], 422);
        }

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

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinical_note.amended',
            tenantId: $tenantId,
            resourceType: 'clinical_note_amendment',
            resourceId: $amendment->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'clinical_note_id' => $note->id,
            ]
        );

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
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }
        $tenantId = (int) $tenantContext->getTenantId();
        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        $this->assertVerifiedClinicalDentist($request, $tenantId, $patientVisit);
        $actor = $request->user();

        $validated = $request->validate([
            'follow_up_decision' => ['required', 'string', 'in:none,scheduled,recall'],
            'follow_up_date' => ['nullable', 'date', 'after_or_equal:today'],
            'follow_up_time' => ['nullable', 'string', 'max:10'],
            'follow_up_scheduling_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time'],
            'follow_up_notes' => ['nullable', 'string', 'max:1000'],
            'follow_up_dentist_id' => ['nullable', 'integer'],
            'clinical_summary' => ['nullable', 'string', 'max:2000'],
            'payment_amount' => ['nullable', 'numeric', 'min:0'],
            'package_payment_amount' => ['nullable', 'numeric', 'min:0'],
            'patient_package_id' => ['nullable', 'integer'],
            'payment_method' => ['nullable', 'string', 'in:cash,card,credit_card,debit_card,gcash,maya,bank_transfer,other'],
            'reference_number' => ['nullable', 'string', 'max:100'],
        ]);

        $result = $action->execute($patientVisit, $actor, $validated);

        return response()->json($result);
    }

    /**
     * Dispatch official payment receipt via email to registered patient through TransactionalEmailService (BE-03).
     */
    public function sendReceipt(Request $request, int $visit): JsonResponse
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

        $this->assertClinicalWriteAllowed($tenantId);

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->with(['patient', 'treatingDoctor', 'tenant', 'branch'])
            ->firstOrFail();

        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical access is prohibited.');
        }

        $actor = $request->user();
        $capabilityResolver = app(CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'solo_practice';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $canSend = $actor && (
            $isSoloPracticeAdmin
            || ($actor->isVerifiedDentist($tenantId) && ! ($branchContext->isOrgAdminBypass() ?? false))
            || $capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext)
            || $capabilityResolver->can($actor, 'billing.write', $tenantContext, $branchContext)
        );
        if (! $canSend) {
            abort(403, 'UNAUTHORIZED_RECEIPT_DISPATCH: Only a verified clinician or authorized billing staff may dispatch official receipts.');
        }

        $emailService = app(TransactionalEmailService::class);
        $resolvedEmail = $emailService->resolvePatientEmail($patientVisit->patient);

        if ($resolvedEmail === null) {
            return response()->json([
                'success' => false,
                'message' => 'Patient has no valid email address on record.',
            ], 422);
        }

        $invoice = Invoice::where('visit_id', $patientVisit->id)
            ->where('tenant_id', $tenantId)
            ->where('invoice_status', '!=', 'void')
            ->latest('id')
            ->first();

        $delivery = $emailService->dispatchClinicalReceiptEmail(
            visit: $patientVisit,
            invoice: $invoice,
            actorUserId: (int) $actor->id
        );

        if ($delivery->status === 'failed_terminal') {
            return response()->json([
                'success' => false,
                'delivery_id' => $delivery->id,
                'delivery_status' => $delivery->status,
                'message' => $delivery->last_error ?: 'Patient has no valid email address on record.',
            ], 422);
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinical_receipt.dispatched',
            tenantId: $tenantId,
            resourceType: 'patient_visit',
            resourceId: $patientVisit->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'invoice_id' => $invoice?->id,
                'delivery_id' => $delivery->id,
                'recipient_masked' => TransactionalEmailService::maskEmail($resolvedEmail),
            ]
        );

        $maskedEmail = TransactionalEmailService::maskEmail($resolvedEmail);

        return response()->json([
            'success' => true,
            'delivery_id' => $delivery->id,
            'delivery_status' => $delivery->status,
            'message' => "Official receipt queued for delivery to {$maskedEmail}.",
        ]);
    }

    private function assertClinicalWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, true);
    }

    private function assertVerifiedClinicalDentist(Request $request, int $tenantId, PatientVisit $patientVisit): void
    {
        $this->assertClinicalWriteAllowed($tenantId);

        if ((int) $patientVisit->tenant_id !== $tenantId) {
            abort(403, 'Cross-tenant clinical access is prohibited.');
        }

        $branchContext = BranchContext::current();
        $branchId = (int) ($branchContext?->getBranchId() ?? 0);
        if ($branchId > 0 && ! ($branchContext?->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical access is prohibited.');
        }

        $actor = $request->user();

        $tenantOperationsMode = TenantContext::current()?->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'solo_practice';
        $branchOperationsMode = $branchContext?->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = TenantContext::current()?->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        if (! $isSoloPracticeAdmin && (! $actor || ! $actor->isVerifiedDentist($tenantId))) {
            abort(403, 'Only a verified dentist can author, sign, or complete clinical encounters.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        if ($tenantTracksBranches && $branchId > 0 && ! ($branchContext?->isOrgAdminBypass() ?? false)) {
            if (! $actor->getActiveBranchMembership($tenantId, $branchId)) {
                abort(403, 'Doctor is not an active member of this branch.');
            }
        }
    }
}
