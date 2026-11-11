<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Http\Controllers\Controller;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class ClinicAdminController extends Controller
{
    private const LEGACY_TAB_REDIRECTS = [
        'team' => 'app.admin.team',
        'invitations' => 'app.admin.invitations',
        'dentists' => 'app.admin.doctors',
        'doctors' => 'app.admin.doctors',
        'staff' => 'app.admin.staff_matrix',
        'staff-matrix' => 'app.admin.staff_matrix',
        'branches' => 'app.admin.branches',
        'roles' => 'app.admin.roles',
        'preferences' => 'app.admin.preferences',
        'exports' => 'app.admin.exports',
    ];

    public function __construct(
        private readonly ClinicAdminWorkspaceService $workspaceService
    ) {}

    /**
     * Render the Clinic Admin Dashboard (/app/foundation and /app/admin)
     * or a capability-scoped safe landing overview for non-admin users.
     */
    public function dashboard(Request $request): Response|RedirectResponse
    {
        $requestedTab = strtolower(trim((string) $request->query('tab', '')));
        if ($requestedTab !== '' && isset(self::LEGACY_TAB_REDIRECTS[$requestedTab])) {
            return redirect()->route(self::LEGACY_TAB_REDIRECTS[$requestedTab]);
        }

        [$tenantId, $branchId, $ctx] = $this->resolveAdminContext($request);

        if (! $ctx['is_admin']) {
            return Inertia::render('Foundation/Index', [
                'isAdmin' => false,
                'adminPermissions' => $ctx['permissions'],
                'dashboard' => null,
                'branches' => [],
                'seatGovernance' => null,
            ]);
        }

        return Inertia::render('Foundation/Index', [
            'isAdmin' => true,
            'adminPermissions' => $ctx['permissions'],
            'dashboard' => $this->workspaceService->buildDashboardOverview($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Team & Users Directory (/app/admin/team).
     */
    public function team(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/Team', [
            'adminPermissions' => $ctx['permissions'],
            'members' => $this->workspaceService->getMembersData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Workforce Invitations Queue (/app/admin/invitations).
     */
    public function invitations(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/Invitations', [
            'adminPermissions' => $ctx['permissions'],
            'invitations' => $this->workspaceService->getInvitationsData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Doctors, PRC Credentials & Weekly Schedules (/app/admin/doctors).
     */
    public function doctors(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/Doctors', [
            'adminPermissions' => $ctx['permissions'],
            'dentists' => $this->workspaceService->getDentistsData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Staff & Multi-Branch Matrix (/app/admin/staff-matrix).
     */
    public function staffMatrix(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/StaffMatrix', [
            'adminPermissions' => $ctx['permissions'],
            'members' => $this->workspaceService->getMembersData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Operational Branches Configuration (/app/admin/branches).
     */
    public function branches(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/Branches', [
            'adminPermissions' => $ctx['permissions'],
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Roles, Clinical Standing & Permission Governance Matrix (/app/admin/roles).
     */
    public function roles(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/Roles', [
            'adminPermissions' => $ctx['permissions'],
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Clinic Preferences, Operations Mode & Service Fee Catalog (/app/admin/preferences).
     */
    public function preferences(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        $prefs = $this->workspaceService->getPreferencesData($tenantId);

        return Inertia::render('Admin/Preferences', [
            'adminPermissions' => $ctx['permissions'],
            'clinicSettings' => $prefs['clinicSettings'],
            'procedureTemplates' => $prefs['procedureTemplates'],
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Cryptographic Clinic Data Exports (/app/admin/exports).
     */
    public function exports(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx, requireTenantWide: true);

        if (! ($ctx['permissions']['can_export_data'] ?? false)) {
            abort(403, 'UNAUTHORIZED_EXPORT: Data export access denied.');
        }

        return Inertia::render('Admin/Exports', [
            'adminPermissions' => $ctx['permissions'],
            'exports' => $this->workspaceService->getExportsData($tenantId),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Resolve active TenantContext, BranchContext, and scoped admin permissions.
     *
     * @return array{0: int, 1: ?int, 2: array<string, mixed>}
     */
    private function resolveAdminContext(Request $request): array
    {
        $tenantCtx = TenantContext::current();
        if (! $tenantCtx) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = BranchContext::current()?->getBranchId();
        $user = $request->user();
        if (! $user) {
            abort(401, 'UNAUTHENTICATED');
        }

        $ctx = $this->workspaceService->resolveContext($user, $tenantId, $branchId ? (int) $branchId : null, $request);

        return [$tenantId, $branchId ? (int) $branchId : null, $ctx];
    }
}
