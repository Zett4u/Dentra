<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Actions\UpdatePatientAction;
use App\Domains\Patient\Services\PatientDirectoryService;
use App\Domains\Patient\Services\PatientProfileService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdatePatientRequest;
use App\Models\Patient;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

class PatientDirectoryController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly PatientDirectoryService $directoryService,
        private readonly PatientProfileService $profileService,
    ) {}

    /**
     * Render the live, paginated Patient Directory with secure search filtering.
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

        $search = trim((string) $request->input('search', ''));
        $perPage = (int) $request->input('per_page', PatientDirectoryService::DEFAULT_PER_PAGE);

        try {
            $paginator = $this->directoryService->paginate($user, $tenantContext, $branchContext, [
                'search' => $search !== '' ? $search : null,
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

        $inertiaResponse = Inertia::render('Patients/RegistryShell', [
            'patients' => $paginator,
            'filters' => [
                'search' => $search,
            ],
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
    public function show(Request $request, int|string $patient): SymfonyResponse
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

        if (! $request->wantsJson() || $request->header('X-Inertia')) {
            return redirect()->to('/app/patients?search='.urlencode((string) $patientRecord->chart_number));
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
}
