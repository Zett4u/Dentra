<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Actions\UpdatePatientAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientDirectoryService;
use App\Domains\Patient\Services\PatientDoctorAssignmentService;
use App\Domains\Patient\Services\PatientProfileService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdatePatientRequest;
use App\Models\ClinicalNote;
use App\Models\Patient;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientReleaseLog;
use App\Models\PatientVisit;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

class PatientDirectoryController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly PatientDirectoryService $directoryService,
        private readonly PatientProfileService $profileService,
        private readonly PatientDoctorAssignmentService $assignmentService,
    ) {}

    /**
     * Render the live, paginated Patient Directory with secure search & doctor-assignment tabs.
     * Enforces fail-closed tenant scoping, branch assignment filtering, and contact masking.
     */
    public function index(Request $request): SymfonyResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        // Authoritative server-side policy check: requires 'patients.list' or historical read-only continuity
        if (! $this->directoryService->canAccessDirectory($user, $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to view the Patient Directory.');
        }

        // Backward-compatible deep-linking: redirect query ?patient_id=X&tab=Y to canonical workspace route
        if ($request->filled('patient_id')) {
            $patientId = $request->query('patient_id');
            $tab = $request->query('tab');
            $targetUrl = '/app/patients/'.urlencode((string) $patientId);
            if ($tab) {
                $targetUrl .= '?tab='.urlencode((string) $tab);
            }

            return redirect()->to($targetUrl);
        }

        $search = trim((string) $request->input('search', ''));
        $assignment = (string) $request->input('assignment', 'all');
        if (! in_array($assignment, ['all', 'assigned', 'unassigned', 'my_patients'], true)) {
            $assignment = 'all';
        }
        $doctorId = (int) $request->input('doctor_id', 0);
        $perPage = (int) $request->input('per_page', PatientDirectoryService::DEFAULT_PER_PAGE);

        try {
            $paginator = $this->directoryService->paginate($user, $tenantContext, $branchContext, [
                'search' => $search !== '' ? $search : null,
                'assignment' => $assignment,
                'doctor_id' => $doctorId > 0 ? $doctorId : null,
                'per_page' => $perPage,
                'page' => (int) $request->input('page', 1),
            ]);
        } catch (AuthorizationException) {
            abort(403, 'Insufficient capability to view the Patient Directory.');
        }

        if ($request->wantsJson()) {
            return response()->json($paginator)->withHeaders([
                'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
                'Pragma' => 'no-cache',
            ]);
        }

        $canViewMedicalAlerts = $this->capabilityResolver->can($user, 'clinical_records.read_limited', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext);
        $canEditMedicalAlerts = $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext);

        $actorRole = $this->assignmentService->resolveActorRole($user, $tenantContext);
        $tabCounts = $this->directoryService->tabCounts(
            $user,
            $tenantContext,
            $branchContext,
            $search !== '' ? $search : null
        );
        $eligibleDoctors = $this->assignmentService->listEligibleDoctors($tenantContext, $branchContext);

        $inertiaResponse = Inertia::render('Patients/RegistryShell', [
            'patients' => $paginator,
            'filters' => [
                'search' => $search,
                'assignment' => $assignment,
                'doctor_id' => $doctorId > 0 ? $doctorId : null,
            ],
            'tabCounts' => $tabCounts,
            'eligibleDoctors' => $eligibleDoctors,
            'actorRole' => $actorRole,
            'shellMetadata' => [
                'phase' => 'S1-06.2',
                'targetTicket' => 'S1-06.2',
                'isSyntheticShell' => false,
                'persistenceEnabled' => true,
                'notice' => 'LIVE PATIENT DIRECTORY ACTIVE — S1-06.2 live database directory indexed via B-tree & HMAC blind indexes with privacy contact masking.',
            ],
            'permissions' => [
                'canViewPatients' => true,
                'canCreatePatient' => $this->capabilityResolver->can($user, 'patients.create', $tenantContext, $branchContext),
                'canEditPatient' => $this->capabilityResolver->can($user, 'patients.edit', $tenantContext, $branchContext),
                'canViewMedicalAlerts' => $canViewMedicalAlerts,
                'canEditMedicalAlerts' => $canEditMedicalAlerts,
            ],
        ]);

        return $inertiaResponse->toResponse($request)->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Retrieve a single read-only patient profile.
     * Enforces strict tenant boundary (404 on cross-tenant), branch authorization,
     * decrypts contact PII, and logs an ISO 27001 audit event.
     */
    public function show(Request $request, int|string $patient): SymfonyResponse|InertiaResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = Patient::withoutGlobalScopes()
            ->where('id', $patient)
            ->first();

        // Strict cross-tenant prevention: return 404 if not found or belongs to another tenant
        if (! $patientRecord || (int) $patientRecord->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        try {
            $profile = $this->profileService->getProfile($patientRecord, $user, $tenantContext, $branchContext);
        } catch (AuthorizationException $e) {
            abort(403, $e->getMessage());
        }

        if ($request->header('X-Inertia') || (! $request->wantsJson() && ! $request->isJson())) {
            return Inertia::render('Patients/Workspace', [
                'patient' => $profile,
                'activeTab' => (string) $request->query('tab', 'overview'),
            ]);
        }

        return response()->json([
            'success' => true,
            'patient' => $profile,
        ])->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Update an existing patient's demographic details.
     * Enforces strict tenant scoping, field allowlisting, re-encryption on change,
     * optimistic concurrency preconditions, and ISO 27001 audit logging.
     */
    public function update(
        UpdatePatientRequest $request,
        int|string $patient,
        UpdatePatientAction $action
    ): JsonResponse|RedirectResponse {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = $request->getTargetPatient();

        try {
            $updatedProfile = $action->execute(
                $patientRecord,
                $request->validated(),
                $user,
                $tenantContext,
                $branchContext
            );
        } catch (AuthorizationException $e) {
            abort(403, $e->getMessage());
        }

        $displayName = $updatedProfile['full_name_formatted'] ?? 'Patient';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "Patient {$displayName} updated successfully.",
                'patient' => $updatedProfile,
            ])->withHeaders([
                'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
                'Pragma' => 'no-cache',
            ]);
        }

        return redirect()->back()->with([
            'success' => "Patient {$displayName} updated successfully.",
            'updatedPatient' => $updatedProfile,
        ]);
    }

    /**
     * Direct assign an unassigned patient to a verified doctor (Legacy staff_assign_patient parity).
     */
    public function assignDoctor(Request $request, int|string $patient): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = Patient::withoutGlobalScopes()->where('id', $patient)->first();
        if (! $patientRecord || (int) $patientRecord->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        $validated = $request->validate([
            'doctor_id' => ['required', 'integer', 'min:1'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        try {
            $assignment = $this->assignmentService->assignDoctor(
                $patientRecord,
                (int) $validated['doctor_id'],
                $user,
                $tenantContext,
                $branchContext,
                $validated['reason'] ?? null
            );
        } catch (AuthorizationException $e) {
            abort(403, $e->getMessage());
        }

        return response()->json([
            'success' => true,
            'message' => "Patient assigned to {$assignment['doctor_name']} successfully.",
            'assignment' => $assignment,
        ])->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Transfer an assigned patient to another verified doctor (Legacy parity with in-service guard & scheduling sync).
     */
    public function transferDoctor(Request $request, int|string $patient): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = Patient::withoutGlobalScopes()->where('id', $patient)->first();
        if (! $patientRecord || (int) $patientRecord->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        $validated = $request->validate([
            'doctor_id' => ['required', 'integer', 'min:1'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        try {
            $transfer = $this->assignmentService->transferDoctor(
                $patientRecord,
                (int) $validated['doctor_id'],
                $user,
                $tenantContext,
                $branchContext,
                $validated['reason'] ?? null
            );
        } catch (AuthorizationException $e) {
            abort(403, $e->getMessage());
        }

        return response()->json([
            'success' => true,
            'message' => "Patient transferred to {$transfer['doctor_name']} successfully.",
            'transfer' => $transfer,
        ])->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Release an assigned patient back to Unassigned with reason logging & active-appointment/in-chair safety guards.
     */
    public function releaseDoctor(Request $request, int|string $patient): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = Patient::withoutGlobalScopes()->where('id', $patient)->first();
        if (! $patientRecord || (int) $patientRecord->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        try {
            $release = $this->assignmentService->releaseDoctor(
                $patientRecord,
                $user,
                $tenantContext,
                $branchContext,
                $validated['reason']
            );
        } catch (AuthorizationException $e) {
            abort(403, $e->getMessage());
        }

        return response()->json([
            'success' => true,
            'message' => 'Patient released back to Unassigned.',
            'release' => $release,
        ])->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Update encrypted chairside allergies & medical alerts on the patient record.
     * Strictly requires clinical_records.write (verified active doctor in operational clinic/branch).
     */
    public function updateMedicalAlerts(
        Request $request,
        int|string $patient,
        PatientCryptoService $cryptoService,
        SecurityAuditService $auditService
    ): JsonResponse {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = Patient::withoutGlobalScopes()->where('id', $patient)->first();
        if (! $patientRecord || (int) $patientRecord->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        if (! $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext, $patientRecord)) {
            abort(403, 'CLINICAL_WRITE_REQUIRED: Only active verified doctors may update chairside medical alerts & allergies.');
        }

        $validated = $request->validate([
            'allergies_summary' => ['nullable', 'string', 'max:2000'],
            'medical_alerts_summary' => ['nullable', 'string', 'max:2000'],
        ]);

        $allergiesInput = array_key_exists('allergies_summary', $validated) ? $validated['allergies_summary'] : null;
        $alertsInput = array_key_exists('medical_alerts_summary', $validated) ? $validated['medical_alerts_summary'] : null;

        $patientRecord->allergies_ciphertext = $cryptoService->encryptClinicalText($allergiesInput);
        $patientRecord->medical_alerts_ciphertext = $cryptoService->encryptClinicalText($alertsInput);
        $patientRecord->medical_alerts_updated_by_user_id = $user->id;
        $patientRecord->medical_alerts_updated_at = now();
        $patientRecord->save();

        $auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'patient.medical_alerts_updated',
            tenantId: (int) $tenantContext->getTenantId(),
            resourceType: 'patient',
            resourceId: (int) $patientRecord->id,
            context: [
                'patient_id' => (int) $patientRecord->id,
                'chart_number' => (string) $patientRecord->chart_number,
                'branch_id' => $branchContext?->getBranchId(),
                'has_allergies' => $patientRecord->allergies_ciphertext !== null,
                'has_medical_alerts' => $patientRecord->medical_alerts_ciphertext !== null,
            ]
        );

        $freshProfile = $this->profileService->getProfile($patientRecord->fresh(), $user, $tenantContext, $branchContext);

        return response()->json([
            'success' => true,
            'message' => 'Chairside allergies & medical alerts updated cleanly.',
            'patient' => $freshProfile,
        ])->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Save / Autosave clinical consultation notes for a patient.
     */
    public function saveNotes(Request $request, int|string $patient): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patientRecord = Patient::withoutGlobalScopes()->where('id', $patient)->first();
        if (! $patientRecord || (int) $patientRecord->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        if (! $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext, $patientRecord)) {
            abort(403, 'CLINICAL_WRITE_REQUIRED: Only verified clinical staff or doctors may record consultation notes.');
        }

        $validated = $request->validate([
            'subjective' => ['nullable', 'string'],
            'objective' => ['nullable', 'string'],
            'assessment' => ['nullable', 'string'],
            'plan' => ['nullable', 'string'],
            'notes_raw' => ['nullable', 'string'],
            'visit_id' => ['nullable', 'integer'],
        ]);

        $tenantId = (int) $tenantContext->getTenantId();
        $visitId = $validated['visit_id'] ?? null;

        $noteQuery = ClinicalNote::where('tenant_id', $tenantId)
            ->where('patient_id', $patientRecord->id);

        if ($visitId) {
            $noteQuery->where('visit_id', $visitId);
        }

        $note = $noteQuery->latest('id')->first();

        if (! $note) {
            $note = new ClinicalNote();
            $note->tenant_id = $tenantId;
            $note->branch_id = $branchContext?->getBranchId() ?? $patientRecord->primary_branch_id;
            $note->patient_id = $patientRecord->id;
            $note->visit_id = $visitId;
            $note->doctor_id = $user->id;
            $note->version = 1;
            $note->is_locked = false;
        }

        if ($note->is_locked) {
            return response()->json([
                'success' => false,
                'message' => 'This clinical note is locked and finalized.',
            ], 422);
        }

        $note->subjective = $validated['subjective'] ?? $note->subjective ?? '';
        $note->objective = $validated['objective'] ?? $note->objective ?? '';
        $note->assessment = $validated['assessment'] ?? $note->assessment ?? '';
        $note->plan = $validated['plan'] ?? $note->plan ?? '';
        $note->doctor_id = $user->id;
        $note->save();

        return response()->json([
            'success' => true,
            'message' => 'Clinical notes autosaved successfully.',
            'note' => [
                'id' => $note->id,
                'visit_id' => $note->visit_id,
                'subjective' => $note->subjective,
                'objective' => $note->objective,
                'assessment' => $note->assessment,
                'plan' => $note->plan,
                'version' => $note->version,
                'is_locked' => $note->is_locked,
            ],
        ]);
    }

    /**
     * Master Clinic Activity & Transfer Feed (Legacy get_global_activity_logs.php parity).
     * Accessible in read-only expired clinics; scoped to doctor's active patients when actor is a doctor.
     */
    public function activityFeed(Request $request): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        if (! $this->directoryService->canAccessDirectory($user, $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to view the Patient Activity Feed.');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = $branchContext?->getBranchId();
        $isOrgAdminBypass = $branchContext?->isOrgAdminBypass() ?? false;
        $actorRole = $this->assignmentService->resolveActorRole($user, $tenantContext);
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $canReadClinical = strtolower($effectiveAccess->getPlanCode()) !== 'clinic-starter'
            && $effectiveAccess->hasFeature('emr')
            && $this->capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext);

        $filter = (string) $request->query('filter', 'all');
        if (! in_array($filter, ['all', 'services', 'transfers', 'visits'], true)) {
            $filter = 'all';
        }
        $search = trim((string) $request->query('search', ''));

        $allowedPatientIds = null;
        if ($actorRole === 'doctor') {
            $allowedPatientIds = PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('doctor_id', $user->id)
                ->where('is_active', true)
                ->pluck('patient_id')
                ->all();

            if (empty($allowedPatientIds)) {
                return response()->json([
                    'success' => true,
                    'filter' => $filter,
                    'events' => [],
                ])->withHeaders([
                    'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
                    'Pragma' => 'no-cache',
                ]);
            }
        }

        $scopeBranchPatient = function ($q) use ($tenantId, $branchId, $isOrgAdminBypass, $allowedPatientIds) {
            $q->where('tenant_id', $tenantId);
            if ($allowedPatientIds !== null) {
                $q->whereIn('patient_id', $allowedPatientIds);
            }
            if ($branchId && ! $isOrgAdminBypass) {
                $q->whereHas('patient.branchAssignments', function ($sub) use ($tenantId, $branchId) {
                    $sub->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('branch_id', $branchId);
                });
            }
        };

        $feed = collect();

        // 1. Transfers & Direct Assignments
        if (in_array($filter, ['all', 'transfers'], true)) {
            $assignmentsQuery = PatientDoctorAssignment::withoutGlobalScopes()
                ->with(['patient', 'doctor', 'assignedBy']);
            $scopeBranchPatient($assignmentsQuery);
            foreach ($assignmentsQuery->orderByDesc('id')->limit(60)->get() as $asg) {
                if (! $asg->patient) {
                    continue;
                }
                $docName = User::formatDoctorName($asg->doctor, 'Doctor');
                $patientName = trim("{$asg->patient->last_name}, {$asg->patient->first_name}");
                $isTransfer = $asg->transfer_type === 'direct_transfer';
                $feed->push([
                    'id' => 'feed-asg-'.$asg->id,
                    'type' => 'transfers',
                    'category' => $isTransfer ? 'doctor_transfer' : 'doctor_assignment',
                    'patient_id' => (int) $asg->patient->id,
                    'patient_name' => $patientName,
                    'chart_number' => (string) $asg->patient->chart_number,
                    'title' => $isTransfer ? "Transferred to {$docName}" : "Assigned to {$docName}",
                    'description' => $asg->transfer_reason ?: ($asg->is_active ? 'Active assignment' : 'Historical assignment'),
                    'actor_name' => $asg->assignedBy?->name ?? 'Clinic Staff',
                    'occurred_at' => $asg->assigned_at?->toIso8601String() ?? $asg->created_at?->toIso8601String(),
                ]);
            }

            $releasesQuery = PatientReleaseLog::withoutGlobalScopes()
                ->with(['patient', 'fromDoctor', 'releasedBy']);
            $scopeBranchPatient($releasesQuery);
            foreach ($releasesQuery->orderByDesc('id')->limit(60)->get() as $rel) {
                if (! $rel->patient) {
                    continue;
                }
                $fromName = User::formatDoctorName($rel->fromDoctor, 'Doctor');
                $patientName = trim("{$rel->patient->last_name}, {$rel->patient->first_name}");
                $feed->push([
                    'id' => 'feed-rel-'.$rel->id,
                    'type' => 'transfers',
                    'category' => 'doctor_release',
                    'patient_id' => (int) $rel->patient->id,
                    'patient_name' => $patientName,
                    'chart_number' => (string) $rel->patient->chart_number,
                    'title' => "Released from {$fromName} to Unassigned",
                    'description' => $rel->reason,
                    'actor_name' => $rel->releasedBy?->name ?? 'Clinic Staff',
                    'occurred_at' => $rel->released_at?->toIso8601String() ?? $rel->created_at?->toIso8601String(),
                ]);
            }
        }

        // 2. Services Rendered (Digital Index Card / Treatment Ledger)
        if (in_array($filter, ['all', 'services'], true)) {
            $ledgerQuery = VisitTreatmentLedger::where('is_deleted', false)
                ->with(['patient', 'doctor']);
            $scopeBranchPatient($ledgerQuery);
            foreach ($ledgerQuery->orderByDesc('id')->limit(60)->get() as $row) {
                if (! $row->patient) {
                    continue;
                }
                $docName = User::formatDoctorName($row->doctor, 'Clinic Dentist');
                $patientName = trim("{$row->patient->last_name}, {$row->patient->first_name}");
                $netFeeFormatted = '₱'.number_format(max(0.0, (float) $row->fee - (float) $row->discount_amount), 2);
                $feed->push([
                    'id' => 'feed-svc-'.$row->id,
                    'type' => 'services',
                    'category' => 'treatment_service',
                    'patient_id' => (int) $row->patient->id,
                    'patient_name' => $patientName,
                    'chart_number' => (string) $row->patient->chart_number,
                    'title' => $canReadClinical ? (string) $row->finding : 'Treatment Service (Clinical details restricted)',
                    'description' => $canReadClinical
                        ? 'Tooth: '.($row->tooth_number ?: 'General').' • Net Fee: '.$netFeeFormatted
                        : 'Net Fee: '.$netFeeFormatted.' • Clinical details restricted',
                    'actor_name' => $docName,
                    'occurred_at' => $row->created_at?->toIso8601String(),
                ]);
            }
        }

        // 3. Clinical Visits / Encounters & New Registrations
        if (in_array($filter, ['all', 'visits'], true)) {
            $visitQuery = PatientVisit::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->with(['patient', 'treatingDoctor', 'scheduledDoctor']);
            $scopeBranchPatient($visitQuery);
            foreach ($visitQuery->orderByDesc('id')->limit(60)->get() as $visit) {
                if (! $visit->patient) {
                    continue;
                }
                $doc = $visit->treatingDoctor ?? $visit->scheduledDoctor;
                $docName = User::formatDoctorName($doc, 'Attending Dentist');
                $patientName = trim("{$visit->patient->last_name}, {$visit->patient->first_name}");
                $feed->push([
                    'id' => 'feed-vis-'.$visit->id,
                    'type' => 'visits',
                    'category' => 'clinical_visit',
                    'patient_id' => (int) $visit->patient->id,
                    'patient_name' => $patientName,
                    'chart_number' => (string) $visit->patient->chart_number,
                    'title' => 'Clinical Visit #'.$visit->id.' ('.strtoupper((string) $visit->status).')',
                    'description' => $canReadClinical
                        ? ($visit->clinical_summary ?: ($visit->chief_complaint ?: 'Chairside clinical visit'))
                        : 'Chairside clinical visit (Clinical summary restricted)',
                    'actor_name' => $docName,
                    'occurred_at' => $visit->started_at?->toIso8601String() ?? $visit->created_at?->toIso8601String(),
                ]);
            }
        }

        if ($search !== '') {
            $needle = mb_strtolower($search);
            $feed = $feed->filter(function (array $ev) use ($needle) {
                return str_contains(mb_strtolower($ev['patient_name']), $needle)
                    || str_contains(mb_strtolower($ev['chart_number']), $needle)
                    || str_contains(mb_strtolower($ev['title']), $needle)
                    || str_contains(mb_strtolower($ev['description']), $needle)
                    || str_contains(mb_strtolower($ev['actor_name']), $needle);
            })->values();
        }

        $sorted = $feed->sortByDesc('occurred_at')->values()->take(100);

        return response()->json([
            'success' => true,
            'filter' => $filter,
            'actor_role' => $actorRole,
            'events' => $sorted,
        ])->withHeaders([
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
        ]);
    }
}
