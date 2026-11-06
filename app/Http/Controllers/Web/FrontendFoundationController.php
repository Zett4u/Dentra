<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Services\Crypto\CryptoService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;

class FrontendFoundationController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
    ) {}

    /**
     * Redirect root traffic to the appropriate clinic dashboard or authentication gateway.
     */
    public function root(Request $request): RedirectResponse
    {
        if (! Auth::check()) {
            return redirect()->route('login');
        }

        $user = $request->user();
        if (! $user) {
            return redirect()->route('login');
        }

        $role = $user->role ?? null;

        $tenantId = $request->session()->get('active_tenant_id');
        if ($tenantId) {
            $membership = $user->getActiveTenantMembership((int) $tenantId);
            if ($membership && ! empty($membership->role)) {
                $role = $membership->role;
            }
        } elseif ($firstMembership = $user->tenantMemberships()->where('status', 'active')->first()) {
            $role = $firstMembership->role;
        }

        return match ($role) {
            'doctor' => redirect()->route('app.dcc.index'),
            'staff' => redirect()->route('app.staff.dashboard'),
            'admin', 'org_owner', 'branch_admin' => redirect()->route('app.foundation'),
            default => redirect()->route('login', ['error' => 'UNAUTHORIZED_ROLE']),
        };
    }

    /**
     * Render the public authentication gateway page.
     * Never exposes authenticated tenant/branch/capability props.
     */
    public function loginNotice(Request $request): Response
    {
        $error = $request->session()->get('error') ?? $request->query('error');
        $errorDescription = $request->session()->get('error_description') ?? $request->query('error_description');
        $notice = $request->session()->get('notice') ?? $request->query('notice');

        return Inertia::render('Auth/LoginNotice', [
            'devAuthEnabled' => $this->isDevAuthAllowed(),
            'error' => $error ? (string) $error : null,
            'errorDescription' => $errorDescription ? (string) $errorDescription : null,
            'notice' => $notice ? (string) $notice : null,
            'ssoUrl' => route('web.auth.xoftware.redirect'),
        ]);
    }

    /**
     * Render the Frontend Foundation & Clinical Administration Hub.
     */
    public function foundation(Request $request): Response
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();

        // 1. Branches
        $branches = Branch::where('tenant_id', $tenantId)
            ->withCount('memberships')
            ->get()
            ->map(fn ($b) => [
                'id' => (int) $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'status' => $b->status,
                'address' => $b->address,
                'phone' => $b->phone,
                'memberships_count' => (int) $b->memberships_count,
                'created_at' => $b->created_at?->toIso8601String(),
            ]);

        // 2. Doctor Credentialing
        $doctorMemberships = TenantMembership::where('tenant_id', $tenantId)
            ->where('role', 'doctor')
            ->with(['user.dentistProfiles'])
            ->get();

        $dentists = $doctorMemberships->map(function ($m) use ($tenantId) {
            $u = $m->user;
            $profile = $u?->getDentistProfile($tenantId);

            return [
                'user_id' => (int) $u->id,
                'name' => $u->name,
                'email' => $u->getEmailAddress(),
                'dentist_profile_id' => $profile?->id,
                'license_number' => $profile?->license_number ?? '',
                'specialization' => $profile?->specialization ?? 'General Dentistry',
                'can_prescribe' => (bool) ($profile?->canPrescribe() ?? false),
                'can_supervise' => (bool) ($profile?->can_supervise ?? false),
                'verification_status' => $profile?->verification_status ?? 'unverified',
                'is_verified' => (bool) ($profile?->isVerified() ?? false),
                'verified_at' => $profile?->verified_at?->toIso8601String(),
                'verified_by_name' => $profile?->verifiedBy?->name,
                'expires_at' => $profile?->expires_at?->format('Y-m-d'),
            ];
        });

        // 3. Staff & Branch Assignments
        $staffMemberships = TenantMembership::where('tenant_id', $tenantId)
            ->whereIn('role', ['admin', 'doctor', 'staff'])
            ->with(['user'])
            ->get();

        $staff = $staffMemberships->map(function ($m) use ($tenantId) {
            $u = $m->user;
            $assignedBranchIds = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $u->id)
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->all();

            return [
                'user_id' => (int) $u->id,
                'name' => $u->name,
                'email' => $u->getEmailAddress(),
                'tenant_role' => $m->role,
                'status' => $m->status,
                'assigned_branch_ids' => $assignedBranchIds,
            ];
        });

        // 4. Data Exports
        $exports = DataExport::where('tenant_id', $tenantId)
            ->orderBy('id', 'desc')
            ->take(10)
            ->get()
            ->map(fn ($exp) => [
                'id' => (int) $exp->id,
                'status' => $exp->status,
                'checksum' => $exp->checksum,
                'file_size_bytes' => $exp->file_size_bytes,
                'created_at' => $exp->created_at?->toIso8601String(),
                'completed_at' => $exp->completed_at?->toIso8601String(),
                'download_url' => route('app.foundation.exports.download', ['export' => $exp->id]),
            ]);

        // 5. Clinic Preferences & Procedure Catalog
        $tenantModel = Tenant::find($tenantId);
        $clinicSettings = [
            'name' => $tenantModel?->name ?? 'DENTRA Clinic',
            'timezone' => $tenantModel?->timezone ?? 'Asia/Manila',
            'currency' => $tenantModel?->currency ?? 'PHP',
            'default_clinical_chart' => $tenantModel?->default_clinical_chart ?? 'split',
        ];

        $procedureTemplates = \App\Models\ProcedureTemplate::where('tenant_id', $tenantId)
            ->orderBy('sort_order')
            ->orderBy('finding_text')
            ->get()
            ->map(fn (\App\Models\ProcedureTemplate $pt) => [
                'id' => (int) $pt->id,
                'trigger_keyword' => $pt->trigger_keyword,
                'finding_text' => $pt->finding_text,
                'default_fee' => (float) $pt->default_fee,
                'clinical_summary' => $pt->clinical_summary,
                'tooth_number_hint' => $pt->tooth_number_hint,
                'is_active' => (bool) $pt->is_active,
            ]);

        return Inertia::render('Foundation/Index', [
            'branches' => $branches,
            'dentists' => $dentists,
            'staff' => $staff,
            'exports' => $exports,
            'clinicSettings' => $clinicSettings,
            'procedureTemplates' => $procedureTemplates,
            'architecture' => [
                'adr' => 'ADR-002',
                'stack' => [
                    'backend' => 'Laravel 12.70.2',
                    'bridge' => 'Inertia.js v2',
                    'ui' => 'React 19 + TypeScript (strict)',
                    'styling' => 'Tailwind CSS v4 + Vite 7',
                ],
                'tokenStoragePolicy' => 'Strictly HttpOnly session cookies; zero localStorage/sessionStorage tokens.',
                'sharedPropsPolicy' => 'Strictly non-PHI operational context; patient data forbidden in shared props.',
            ],
        ]);
    }

    /**
     * Update Clinic Settings & Clinical Preferences (including Default Clinical Chart mode).
     */
    public function updateClinicalPreferences(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to update clinical preferences.');
        }

        $validated = $request->validate([
            'default_clinical_chart' => 'required|string|in:digital_index_card,odontogram,split',
            'name' => 'nullable|string|max:255',
            'timezone' => 'nullable|string|max:64',
            'currency' => 'nullable|string|max:10',
        ]);

        $tenant = Tenant::findOrFail($tenantId);
        $updates = [
            'default_clinical_chart' => $validated['default_clinical_chart'],
        ];
        if (! empty($validated['name'])) {
            $updates['name'] = trim($validated['name']);
        }
        if (! empty($validated['timezone'])) {
            $updates['timezone'] = trim($validated['timezone']);
        }
        if (! empty($validated['currency'])) {
            $updates['currency'] = strtoupper(trim($validated['currency']));
        }

        $tenant->update($updates);

        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinic.preferences.updated',
            tenantId: $tenantId,
            resourceType: 'tenant',
            resourceId: (int) $tenant->id,
            context: [
                'default_clinical_chart' => $validated['default_clinical_chart'],
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'default_clinical_chart' => $tenant->default_clinical_chart,
                'message' => 'Clinical preferences and default chart view updated.',
            ]);
        }

        return redirect()->back()->with('success', 'Clinical preferences updated.');
    }

    /**
     * Add or update a service/procedure catalog template for the clinic.
     */
    public function storeProcedureTemplate(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            abort(403, 'UNAUTHORIZED: Only Clinic Administrators or Doctors can manage procedure templates.');
        }

        $validated = $request->validate([
            'trigger_keyword' => 'required|string|max:60',
            'finding_text' => 'required|string|max:255',
            'default_fee' => 'required|numeric|min:0',
            'clinical_summary' => 'nullable|string|max:500',
            'tooth_number_hint' => 'nullable|string|max:30',
        ]);

        $template = \App\Models\ProcedureTemplate::updateOrCreate(
            [
                'tenant_id' => $tenantId,
                'trigger_keyword' => strtolower(trim($validated['trigger_keyword'])),
            ],
            [
                'finding_text' => trim($validated['finding_text']),
                'default_fee' => (float) $validated['default_fee'],
                'clinical_summary' => $validated['clinical_summary'] ?? null,
                'tooth_number_hint' => $validated['tooth_number_hint'] ?? null,
                'is_active' => true,
            ]
        );

        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinic.procedure_template.saved',
            tenantId: $tenantId,
            resourceType: 'procedure_template',
            resourceId: (int) $template->id,
            context: [
                'trigger_keyword' => $template->trigger_keyword,
                'default_fee' => (float) $template->default_fee,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'template' => $template,
                'message' => "Procedure template '{$template->finding_text}' saved.",
            ]);
        }

        return redirect()->back()->with('success', 'Procedure template saved.');
    }

    /**
     * Create an operational branch for the tenant.
     */
    public function storeBranch(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to configure branches.');
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'slug' => 'nullable|string|max:100',
            'address' => 'nullable|string|max:500',
            'phone' => 'nullable|string|max:50',
        ]);

        $slug = ! empty($validated['slug']) ? Str::slug($validated['slug']) : Str::slug($validated['name']);

        $branch = Branch::create([
            'tenant_id' => $tenantId,
            'name' => $validated['name'],
            'slug' => $slug,
            'status' => 'active',
            'address' => $validated['address'] ?? null,
            'phone' => $validated['phone'] ?? null,
        ]);

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'branch' => $branch, 'message' => 'Operational branch created successfully.']);
        }

        return redirect()->back()->with('success', 'Operational branch created successfully.');
    }

    /**
     * Update professional credentials for a dentist (license, specialization, prescribing/supervising flags).
     * Strictly requires authorized Clinic Administrator standing. Manually entering PRC license number
     * records metadata only and does NOT grant verified standing without administrative verification.
     */
    public function updateDentistCredentials(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Invariant: Clinician cannot self-assign prescribing authority or edit credentials without admin standing
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to manage doctor credentials.');
        }

        // Invariant: Clinicians cannot self-approve restricted privileges or edit their own credentials
        if ((int) $actor->id === (int) $userId) {
            abort(403, 'CLINICIAN_CANNOT_SELF_APPROVE_CREDENTIALS: Clinicians cannot modify or self-approve their own clinical credentials.');
        }

        $targetUser = User::findOrFail($userId);

        $validated = $request->validate([
            'license_number' => 'required|string|max:100',
            'specialization' => 'nullable|string|max:100',
            'can_prescribe' => 'nullable|boolean',
            'can_supervise' => 'nullable|boolean',
        ]);

        $profile = DentistProfile::firstOrCreate(
            ['tenant_id' => $tenantId, 'user_id' => $targetUser->id],
            [
                'specialization' => 'General Dentistry',
                'can_prescribe' => false,
                'can_supervise' => false,
            ]
        );

        $newLicense = trim($validated['license_number']);
        $licenseChanged = ((string) $profile->license_number !== $newLicense);

        if ($licenseChanged) {
            $profile->resetVerification($actor);
        }

        // Clinical Governance: Prescribing authority cannot be granted automatically on manual license number entry
        // It requires verified professional licensing standing
        $wantsPrescribe = (bool) ($validated['can_prescribe'] ?? false);
        $canPrescribe = (! $licenseChanged && $profile->isVerified()) ? $wantsPrescribe : false;

        $profile->update([
            'license_number' => $newLicense,
            'specialization' => $validated['specialization'] ?? $profile->specialization,
            'can_prescribe' => $canPrescribe,
            'can_supervise' => (bool) ($validated['can_supervise'] ?? false),
        ]);

        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.updated',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'can_prescribe' => (bool) $profile->can_prescribe,
                'can_supervise' => (bool) $profile->can_supervise,
                'verification_status' => $profile->verification_status,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => 'Dentist credentials updated.']);
        }

        return redirect()->back()->with('success', 'Dentist credentials updated.');
    }

    /**
     * Verify a doctor's credentials and clinical standing.
     */
    public function verifyDentist(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to verify credentials.');
        }

        $targetUser = User::findOrFail($userId);
        $profile = DentistProfile::where('tenant_id', $tenantId)->where('user_id', $targetUser->id)->firstOrFail();

        // Domain method enforces doctor cannot self-verify and platform admin cannot verify
        $profile->verify($actor);

        // Explicit administrative review grants prescribing authority upon verification
        $canPrescribe = $request->has('can_prescribe') ? $request->boolean('can_prescribe') : true;
        $profile->update(['can_prescribe' => $canPrescribe]);

        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.verified',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'license_number' => $profile->license_number,
                'can_prescribe' => (bool) $profile->can_prescribe,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => "Doctor {$targetUser->name} credentials verified."]);
        }

        return redirect()->back()->with('success', "Doctor {$targetUser->name} credentials verified.");
    }

    /**
     * Revoke a doctor's credentials.
     * Revoking standing immediately invalidates capability cache and blocks encounters/prescriptions.
     */
    public function revokeDentist(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to revoke credentials.');
        }

        $targetUser = User::findOrFail($userId);
        $profile = DentistProfile::where('tenant_id', $tenantId)->where('user_id', $targetUser->id)->firstOrFail();

        $profile->revoke($actor);

        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.revoked',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => "Doctor {$targetUser->name} credentials revoked."]);
        }

        return redirect()->back()->with('success', "Doctor {$targetUser->name} credentials revoked.");
    }

    /**
     * Assign or unassign staff/doctor to an operational branch.
     */
    public function assignStaffBranch(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to configure branch assignments.');
        }

        $validated = $request->validate([
            'user_id' => 'required|integer',
            'branch_id' => 'required|integer',
            'assigned' => 'required|boolean',
        ]);

        $branch = Branch::where('tenant_id', $tenantId)->findOrFail($validated['branch_id']);
        $targetUser = User::findOrFail($validated['user_id']);

        if ($validated['assigned']) {
            BranchMembership::firstOrCreate(
                [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branch->id,
                    'user_id' => $targetUser->id,
                ],
                [
                    'role' => $targetUser->role ?? 'staff',
                    'status' => 'active',
                ]
            );
        } else {
            BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branch->id)
                ->where('user_id', $targetUser->id)
                ->delete();
        }

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => 'Branch assignment updated.']);
        }

        return redirect()->back()->with('success', 'Branch assignment updated.');
    }

    /**
     * Trigger a cryptographic tenant data export.
     */
    public function requestExport(Request $request, TenantDataExport $exportService): JsonResponse|RedirectResponse
    {
        $user = $request->user();
        $tenantCtx = TenantContext::current();

        $export = $exportService->requestExport($user, $tenantCtx);
        $exportService->processExport($export);

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Cryptographic clinic data export generated successfully.',
                'export' => $export->fresh(),
            ]);
        }

        return redirect()->back()->with('success', 'Cryptographic clinic data export generated successfully.');
    }

    /**
     * Download an authorized clinic data export archive with confidentiality and integrity verification.
     */
    public function downloadExport(int|string $export, DataExportAuthorization $auth, Request $request, CryptoService $crypto)
    {
        $exportModel = DataExport::findOrFail($export);
        $user = $request->user();

        if (! $auth->canDownloadExport($user, $exportModel)) {
            abort(403, 'Unauthorized download of clinic export archive.');
        }

        if ($exportModel->isExpired()) {
            abort(410, 'Export archive has expired.');
        }

        if (! Storage::disk('local')->exists($exportModel->archive_path)) {
            abort(404, 'Export archive file not found.');
        }

        $rawArchive = Storage::disk('local')->get($exportModel->archive_path);

        // Verify on-disk checksum integrity
        $calculatedChecksum = hash('sha256', $rawArchive);
        if (! hash_equals((string) $exportModel->checksum, $calculatedChecksum)) {
            abort(500, 'Export archive checksum mismatch. File integrity compromised.');
        }

        // Support authorized on-the-fly decryption if explicitly requested by authorized admin
        if ($request->boolean('decrypt')) {
            try {
                $decryptedContent = $crypto->decryptEnvelope($rawArchive);
                $downloadName = str_replace('.enc.json', '.json', basename($exportModel->archive_path));

                return response($decryptedContent, 200, [
                    'Content-Type' => 'application/json',
                    'Content-Disposition' => "attachment; filename=\"{$downloadName}\"",
                    'X-Archive-Encrypted' => 'false',
                    'X-Checksum-SHA256' => hash('sha256', $decryptedContent),
                ]);
            } catch (\Throwable $e) {
                abort(500, 'Failed to decrypt export archive.');
            }
        }

        // Return AES-256-GCM encrypted envelope
        return response($rawArchive, 200, [
            'Content-Type' => 'application/json',
            'Content-Disposition' => 'attachment; filename="'.basename($exportModel->archive_path).'"',
            'X-Archive-Encrypted' => 'true',
            'X-Encryption-Algorithm' => 'AES-256-GCM',
            'X-Checksum-SHA256' => $exportModel->checksum,
        ]);
    }

    /**
     * Render the S1-05 Patient Registry UI Shell (synthetic demonstration data only).
     *
     * Authoritative server-side policy check: requires 'patients.list' and 'patients.view' capabilities.
     */
    public function patientRegistryShell(Request $request): Response
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        if (
            ! $this->capabilityResolver->can($user, 'patients.list', $tenantContext, $branchContext)
            || ! $this->capabilityResolver->can($user, 'patients.view', $tenantContext, $branchContext)
        ) {
            abort(403, 'Insufficient capability to view the Patient Registry.');
        }

        return Inertia::render('Patients/RegistryShell', [
            'shellMetadata' => [
                'phase' => 'S1-06.1',
                'targetTicket' => 'S1-06.1',
                'isSyntheticShell' => false,
                'persistenceEnabled' => true,
                'notice' => 'REAL PATIENT REGISTRATION ACTIVE — S1-06.1 registration workflow persists encrypted clinical records and allocates atomic chart numbers.',
            ],
            'permissions' => [
                'canViewPatients' => true,
                'canCreatePatient' => $this->capabilityResolver->can($user, 'patients.create', $tenantContext, $branchContext),
                'canEditPatient' => $this->capabilityResolver->can($user, 'patients.edit', $tenantContext, $branchContext),
                'canViewMedicalAlerts' => $this->capabilityResolver->can($user, 'clinical_records.read_limited', $tenantContext, $branchContext)
                    || $this->capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext),
            ],
        ]);
    }

    /**
     * Strictly non-production development session helper for browser smoke verification.
     * Hard-blocked with 404 in production or when app.debug is false.
     */
    public function establishDevSession(Request $request): RedirectResponse
    {
        abort_unless($this->isDevAuthAllowed(), 404);

        $role = (string) $request->input('role', 'staff');
        $allowedRoles = ['org_owner', 'admin', 'doctor', 'staff', 'patient'];
        if (! in_array($role, $allowedRoles, true)) {
            $role = 'staff';
        }

        $tenant = Tenant::firstOrCreate(
            ['slug' => 'dentra-dev-clinic'],
            [
                'name' => 'Dentra Manila Dental Center (Dev)',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
            ]
        );

        $branch = Branch::withoutGlobalScopes()->firstOrCreate(
            [
                'tenant_id' => $tenant->id,
                'slug' => 'mnl-main',
            ],
            [
                'name' => 'Makati Flagship Branch',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
            ]
        );

        $email = "dev.{$role}@dentra.local";
        $user = User::findByEmail($email);
        if (! $user) {
            $user = new User([
                'first_name' => 'Dev',
                'last_name' => ucwords(str_replace('_', ' ', $role)),
                'role' => 'staff',
                'status' => 'active',
                'password' => 'dev-only-non-production-session',
            ]);
            $user->setEmailAddress($email);
            $user->save();
        }

        TenantMembership::updateOrCreate(
            [
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
            ],
            [
                'role' => $role,
                'status' => 'active',
                'joined_at' => now(),
            ]
        );

        $branchRole = in_array($role, ['org_owner', 'admin', 'branch_admin'], true)
            ? 'branch_admin'
            : (in_array($role, ['doctor', 'staff'], true) ? $role : 'staff');

        BranchMembership::updateOrCreate(
            [
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'user_id' => $user->id,
            ],
            [
                'role' => $branchRole,
                'status' => 'active',
            ]
        );

        // Ensure 3 default verified dentists exist in dev clinic for calendar & concurrent-slot testing
        $devDoctorsConfig = [
            [
                'email' => 'dev.doctor.cruz@dentra.local',
                'first_name' => 'Dentist',
                'last_name' => 'Cruz',
                'license_number' => 'PRC-DENT-008472',
                'specialization' => 'General Dentistry & Orthodontics',
            ],
            [
                'email' => 'dev.doctor.santos@dentra.local',
                'first_name' => 'Elena',
                'last_name' => 'Santos',
                'license_number' => 'PRC-DENT-009123',
                'specialization' => 'Prosthodontics & Cosmetic Dentistry',
            ],
            [
                'email' => 'dev.doctor.reyes@dentra.local',
                'first_name' => 'Marco',
                'last_name' => 'Reyes',
                'license_number' => 'PRC-DENT-009845',
                'specialization' => 'Oral Surgery & Endodontics',
            ],
        ];

        // Ensure owner/admin verifier exists
        $adminVerifier = User::findByEmail('dev.org_owner@dentra.local');
        if (! $adminVerifier) {
            $adminVerifier = new User([
                'first_name' => 'Dr. Victoria',
                'last_name' => 'Dominguez',
                'role' => 'admin',
                'status' => 'active',
                'password' => 'dev-only-non-production-session',
            ]);
            $adminVerifier->setEmailAddress('dev.org_owner@dentra.local');
            $adminVerifier->save();
            TenantMembership::updateOrCreate(
                ['tenant_id' => $tenant->id, 'user_id' => $adminVerifier->id],
                ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
            );
        }

        foreach ($devDoctorsConfig as $docSpec) {
            $devDoctor = User::findByEmail($docSpec['email']);
            if (! $devDoctor) {
                $devDoctor = new User([
                    'first_name' => $docSpec['first_name'],
                    'last_name' => $docSpec['last_name'],
                    'role' => 'doctor',
                    'status' => 'active',
                    'password' => 'dev-only-non-production-session',
                ]);
                $devDoctor->setEmailAddress($docSpec['email']);
                $devDoctor->save();
            }

            TenantMembership::updateOrCreate(
                ['tenant_id' => $tenant->id, 'user_id' => $devDoctor->id],
                ['role' => 'doctor', 'status' => 'active', 'joined_at' => now()]
            );
            BranchMembership::updateOrCreate(
                ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $devDoctor->id],
                ['role' => 'doctor', 'status' => 'active']
            );

            $dentistProfile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $devDoctor->id)->first();
            if (! $dentistProfile) {
                $dentistProfile = DentistProfile::create([
                    'tenant_id' => $tenant->id,
                    'user_id' => $devDoctor->id,
                    'license_number' => $docSpec['license_number'],
                    'specialization' => $docSpec['specialization'],
                    'can_prescribe' => true,
                    'can_supervise' => true,
                ]);
                $dentistProfile->verify($adminVerifier);
            }
        }

        if ($role === 'doctor') {
            $userProfile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $user->id)->first();
            if (! $userProfile) {
                $userProfile = DentistProfile::create([
                    'tenant_id' => $tenant->id,
                    'user_id' => $user->id,
                    'license_number' => 'PRC-DENT-007788',
                    'specialization' => 'General Clinical Dentistry',
                    'queue_status' => 'available',
                    'can_prescribe' => true,
                    'can_supervise' => true,
                ]);
                $userProfile->verify($adminVerifier);
            }
        }

        // Ensure dev patients exist for walk-in / queue testing in local/testing environment
        $patientCount = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->count();
        if ($patientCount === 0) {
            $crypto = app(PatientCryptoService::class);
            $devPatients = [
                ['first_name' => 'Juan', 'last_name' => 'Dela Cruz', 'phone' => '09171234567'],
                ['first_name' => 'Maria', 'last_name' => 'Santos', 'phone' => '09187654321'],
                ['first_name' => 'Carlos', 'last_name' => 'Reyes', 'phone' => '09191112233'],
            ];

            foreach ($devPatients as $idx => $pData) {
                $phoneEnc = $crypto->encryptPhone($pData['phone']);
                $emailEnc = $crypto->encryptEmail("dev.patient{$idx}@dentra.local");

                $pat = Patient::create([
                    'tenant_id' => $tenant->id,
                    'chart_number' => 'DEV-'.str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT),
                    'first_name' => $pData['first_name'],
                    'last_name' => $pData['last_name'],
                    'dob' => '1990-05-15',
                    'gender' => 'other',
                    'phone_ciphertext' => $phoneEnc['ciphertext'],
                    'phone_lookup_hmac' => $phoneEnc['hmac'],
                    'email_ciphertext' => $emailEnc['ciphertext'],
                    'email_lookup_hmac' => $emailEnc['hmac'],
                    'status' => 'active',
                ]);

                PatientBranchAssignment::create([
                    'tenant_id' => $tenant->id,
                    'patient_id' => $pat->id,
                    'branch_id' => $branch->id,
                    'assignment_type' => 'primary',
                    'assigned_at' => now(),
                ]);
            }
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        $request->session()->put('active_tenant_id', $tenant->id);

        $redirectTo = (string) $request->input('redirect_to', '/app/foundation');
        if (! str_starts_with($redirectTo, '/app/')) {
            $redirectTo = '/app/foundation';
        }

        return redirect($redirectTo);
    }

    private function isDevAuthAllowed(): bool
    {
        return app()->environment(['local', 'testing']) && config('app.debug') === true;
    }
}
