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
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\ClinicalNoteAmendment;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\Tenant;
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
        $actor = $request->user();
        $capabilityResolver = app(CapabilityResolver::class);

        $patientModel = Patient::where('id', $patient)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        if (! $actor || ! $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext, $patientModel)) {
            abort(403, 'UNAUTHORIZED_CLINICAL_WORKSPACE: Verified clinician standing is required to open clinical workspaces.');
        }

        $visitScope = PatientVisit::where('tenant_id', $tenantId)
            ->where('patient_id', $patientModel->id);
        if (! ($branchContext->isOrgAdminBypass() ?? false)) {
            $visitScope->where('branch_id', $branchId);
        }

        $forceNewActivity = $request->query('mode') === 'new_activity' || $request->boolean('standalone');

        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($branchId);
        $timezone = $branch?->getTimezone() ?? ($tenantContext->getTimezone() ?: 'Asia/Manila');
        $today = \Carbon\CarbonImmutable::now($timezone)->toDateString();
        $branchStartOfTodayUtc = \Carbon\CarbonImmutable::parse("{$today} 00:00:00", $timezone)->utc();

        // 1. Check for genuine same-day active open visit (never treat abandoned prior-day open visits as active today)
        if (! $forceNewActivity) {
            $activeVisit = (clone $visitScope)
                ->where('status', 'open')
                ->whereNull('completed_at')
                ->where(function ($q) use ($today, $branchStartOfTodayUtc) {
                    $q->where('started_at', '>=', $branchStartOfTodayUtc)
                        ->orWhereHas('queueTicket', fn ($qt) => $qt->withoutGlobalScopes()->where('queue_date', '>=', $today)->whereIn('status', ['current', 'seated']));
                })
                ->latest('id')
                ->first();

            if ($activeVisit) {
                return redirect()->route('app.clinical.encounters.show', ['visit' => $activeVisit->id]);
            }

            // 2. Check for latest completed visit (read-only historical view)
            $latestVisit = (clone $visitScope)
                ->latest('id')
                ->first();

            if ($latestVisit) {
                return redirect()->route('app.clinical.encounters.show', ['visit' => $latestVisit->id]);
            }
        }

        // 3. Enforce clinical write + subscription entitlement before initializing a new encounter
        $this->assertClinicalWriteAllowed($tenantId);
        if (! $capabilityResolver->can($actor, 'clinical_records.write', $tenantContext, $branchContext, $patientModel)) {
            abort(403, 'CLINICAL_WRITE_REQUIRED: Only verified clinicians may initialize a new clinical encounter.');
        }
        if ($patientModel->isArchived() || $patientModel->isDeceased()) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot initialize clinical encounters for an archived or deceased patient.');
        }

        $assignedDoctorId = $patientModel->activeDoctorAssignment()->value('doctor_id') ?: $actor->id;
        $newVisit = PatientVisit::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'patient_id' => $patientModel->id,
            'doctor_id' => $assignedDoctorId,
            'treating_doctor_id' => $actor->id,
            'appointment_id' => null,
            'queue_ticket_id' => null,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => $forceNewActivity ? 'Standalone clinical activity' : 'Clinical consultation',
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

        $shouldSign = $request->boolean('sign');
        $this->assertClinicalAuthorization($request, $tenantId, $patientVisit, requireVerifiedSigner: $shouldSign);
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
            'signed_by_license' => ($note->is_locked && $dentistProfile && ! DentistProfile::isSoloLicenseMarker($dentistProfile->license_number)) ? $dentistProfile->license_number : null,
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

        // Appending and signing an immutable amendment requires verified clinical signing authority
        $this->assertClinicalAuthorization($request, $tenantId, $patientVisit, requireVerifiedSigner: true);
        $actor = $request->user();

        $validated = $request->validate([
            'amendment_text' => ['required', 'string', 'min:3', 'max:5000'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);

        $amendment = DB::transaction(function () use ($visit, $tenantId, $patientVisit, $actor, $validated) {
            $lockedVisit = PatientVisit::where('id', $visit)
                ->where('tenant_id', $tenantId)
                ->lockForUpdate()
                ->firstOrFail();

            $note = ClinicalNote::where('visit_id', $visit)
                ->where('tenant_id', $tenantId)
                ->lockForUpdate()
                ->first();

            if (! $note) {
                if ($lockedVisit->status !== 'completed') {
                    return null;
                }

                $note = ClinicalNote::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $lockedVisit->branch_id,
                    'visit_id' => $lockedVisit->id,
                    'patient_id' => $lockedVisit->patient_id,
                    'doctor_id' => $lockedVisit->treating_doctor_id ?: $actor->id,
                    'subjective' => ($lockedVisit->chief_complaint ?: $lockedVisit->appointment?->purpose) ?? '',
                    'objective' => '',
                    'assessment' => '',
                    'plan' => '',
                    'is_locked' => true,
                    'locked_at' => $lockedVisit->completed_at ?? now(),
                    'locked_by' => $lockedVisit->treating_doctor_id ?: $actor->id,
                    'version' => 1,
                ]);
            } elseif (! $note->is_locked && $lockedVisit->status !== 'completed') {
                return null;
            }

            return ClinicalNoteAmendment::create([
                'tenant_id' => $note->tenant_id,
                'clinical_note_id' => $note->id,
                'doctor_id' => $actor->id,
                'amendment_text' => $validated['amendment_text'],
                'reason' => $validated['reason'],
                'signed_at' => now(),
            ]);
        });

        if (! $amendment) {
            return response()->json([
                'success' => false,
                'message' => 'Clinical note must be signed and locked before appending an amendment.',
            ], 422);
        }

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
                'clinical_note_id' => $amendment->clinical_note_id,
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

        // Appending and signing an immutable amendment requires verified clinical signing authority
        $this->assertClinicalAuthorization($request, $tenantId, $patientVisit, requireVerifiedSigner: true);
        $actor = $request->user();

        $validated = $request->validate([
            'follow_up_decision' => ['required', 'string', 'in:none,scheduled,recall'],
            'linked_appointment_id' => ['nullable', 'integer', 'min:1'],
            'follow_up_date' => ['nullable', 'date', 'after_or_equal:today'],
            'follow_up_time' => ['nullable', 'string', 'max:10'],
            'follow_up_scheduling_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time'],
            'follow_up_notes' => ['nullable', 'string', 'max:1000'],
            'follow_up_dentist_id' => ['nullable', 'integer'],
            'clinical_summary' => ['nullable', 'string', 'max:2000'],
            'payment_amount' => ['nullable', 'numeric', 'min:0'],
            'target_ledger_id' => ['nullable', 'integer'],
            'package_payment_amount' => ['nullable', 'numeric', 'min:0'],
            'patient_package_id' => ['nullable', 'integer'],
            'payment_method' => ['nullable', 'string', 'in:cash,card,credit_card,debit_card,gcash,maya,bank_transfer,other'],
            'reference_number' => ['nullable', 'string', 'max:100'],
            'idempotency_key' => ['nullable', 'string', 'max:120'],
        ]);

        $result = $action->execute($patientVisit, $actor, $validated);

        return response()->json($result);
    }

    /**
     * Reopen a finalized clinical encounter cleanly for authorized administrative correction
     * without erasing historical invoices or payment transactions.
     */
    public function reopen(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertClinicalWriteAllowed($tenantId);

        $actor = $request->user();
        if (! $actor) {
            abort(403, 'Unauthenticated.');
        }

        $membershipRole = strtolower((string) ($actor->getActiveTenantMembership($tenantId)?->role ?? $tenantContext->getRole() ?? $actor->role));
        if (! in_array($membershipRole, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_REOPEN: Only clinic administrators may reopen a finalized encounter.');
        }

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:5', 'max:500'],
        ]);

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        if ($branchContext && ! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== (int) $branchContext->getBranchId()) {
            abort(403, 'Cross-branch encounter access is prohibited.');
        }

        if ($patientVisit->status !== 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Only finalized (completed) encounters can be reopened.',
            ], 422);
        }

        DB::transaction(function () use ($patientVisit, $tenantId, $actor, $validated): void {
            $lockedVisit = PatientVisit::where('id', $patientVisit->id)
                ->where('tenant_id', $tenantId)
                ->lockForUpdate()
                ->firstOrFail();

            $lockedVisit->status = 'open';
            $lockedVisit->save();

            ClinicalNote::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('visit_id', $lockedVisit->id)
                ->update([
                    'is_locked' => false,
                    'locked_at' => null,
                    'locked_by' => null,
                ]);

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'clinical_encounter.reopened',
                tenantId: $tenantId,
                resourceType: 'patient_visit',
                resourceId: (int) $lockedVisit->id,
                context: [
                    'visit_id' => (int) $lockedVisit->id,
                    'patient_id' => (int) $lockedVisit->patient_id,
                    'branch_id' => (int) $lockedVisit->branch_id,
                    'reason' => trim((string) $validated['reason']),
                ]
            );
        });

        return response()->json([
            'success' => true,
            'message' => 'Encounter reopened for authorized clinical revision. Financial transactions remain intact.',
            'visit_id' => $patientVisit->id,
        ]);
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

        $patientVisit->loadMissing('patient');
        if ($patientVisit->patient && ($patientVisit->patient->isArchived() || $patientVisit->patient->isDeceased())) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot modify clinical records for an archived or deceased patient.');
        }

        $actor = $request->user();
        $capabilityResolver = app(CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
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

    private function assertClinicalAuthorization(
        Request $request,
        int $tenantId,
        PatientVisit $patientVisit,
        bool $requireVerifiedSigner = false
    ): void {
        $this->assertClinicalWriteAllowed($tenantId);

        if ((int) $patientVisit->tenant_id !== $tenantId) {
            abort(403, 'Cross-tenant clinical access is prohibited.');
        }

        $branchContext = BranchContext::current();
        $branchId = (int) ($branchContext?->getBranchId() ?? 0);
        if ($branchId > 0 && ! ($branchContext?->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical access is prohibited.');
        }

        $patientVisit->loadMissing('patient');
        if ($patientVisit->patient && ($patientVisit->patient->isArchived() || $patientVisit->patient->isDeceased())) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot modify clinical records for an archived or deceased patient.');
        }

        $actor = $request->user();
        $capabilityResolver = app(CapabilityResolver::class);
        $effectiveBranchId = $branchId > 0 ? $branchId : (int) $patientVisit->branch_id;

        if (! $actor
            || ! \App\Models\DentistProfile::canOperateClinicalWorkflow($tenantId, (int) $actor->id, $effectiveBranchId, true)
            || ! $capabilityResolver->can($actor, 'clinical_records.write', TenantContext::current(), $branchContext, $patientVisit->patient)
        ) {
            abort(403, 'Only a verified dentist or authorized All-in-One account can prepare clinical records.');
        }

        if ($requireVerifiedSigner) {
            if (! $actor->isVerifiedDentist($tenantId)
                || ! $capabilityResolver->can($actor, 'clinical_records.sign', TenantContext::current(), $branchContext, $patientVisit->patient)
            ) {
                abort(403, 'UNVERIFIED_CLINICAL_SIGNING: Only a dentist with verified PRC credentials can sign, amend, or complete clinical records.');
            }
        }
    }

    private function assertVerifiedClinicalDentist(Request $request, int $tenantId, PatientVisit $patientVisit): void
    {
        $this->assertClinicalAuthorization($request, $tenantId, $patientVisit, requireVerifiedSigner: true);
    }
}
