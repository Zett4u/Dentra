<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class ClinicAdminController extends Controller
{
    private const LEGACY_TAB_REDIRECTS = [
        'staff' => 'app.admin.staff',
        'team' => 'app.admin.team',
        'invitations' => 'app.admin.invitations',
        'dentists' => 'app.admin.doctors',
        'doctors' => 'app.admin.doctors',
        'schedules' => 'app.admin.schedules',
        'staff-matrix' => 'app.admin.staff_matrix',
        'branches' => 'app.admin.branches',
        'roles' => 'app.admin.roles',
        'reports' => 'app.admin.reports',
        'settings' => 'app.admin.settings',
        'preferences' => 'app.admin.preferences',
        'exports' => 'app.admin.exports',
        'audit-logs' => 'app.audit.logs',
    ];

    public function __construct(
        private readonly ClinicAdminWorkspaceService $workspaceService
    ) {}

    /**
     * Render the Clinic Admin Dashboard (/app/admin and /app/foundation)
     * or a capability-scoped safe landing overview for non-admin users.
     */
    public function dashboard(Request $request): Response|RedirectResponse
    {
        if ($request->user()?->is_platform_operator || (string) ($request->user()?->role ?? '') === 'system') {
            return redirect()->route('app.platform.index');
        }

        // Redirect to Mobile Home only on the generic /app/foundation entry point when on a mobile viewport.
        // When an administrator explicitly navigates to /app/admin (Admin Overview), render Admin/Dashboard directly.
        if ($request->routeIs('app.foundation') && FrontendFoundationController::isMobileDevice($request)) {
            return redirect()->route('app.home');
        }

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

        return Inertia::render('Admin/Dashboard', [
            'isAdmin' => true,
            'adminPermissions' => $ctx['permissions'],
            'dashboard' => $this->workspaceService->buildDashboardOverview($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Unified Workforce Management Workspace (/app/admin/workforce).
     * Consolidates Staff Directory, Doctor Credentials & Verification, and Workforce Schedules.
     */
    public function workforce(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        $rawTab = strtolower(trim((string) $request->query('tab', 'directory')));
        $tab = match ($rawTab) {
            'doctors', 'dentists' => 'directory',
            'invitations', 'matrix', 'roles', 'schedules' => $rawTab,
            default => 'directory',
        };

        $rawRole = strtolower(trim((string) $request->query('role', '')));
        $allowedRoles = ['all', 'doctor', 'staff', 'admin', 'branch_admin', 'org_owner'];
        $initialRoleFilter = in_array($rawRole, $allowedRoles, true)
            ? $rawRole
            : (in_array($rawTab, ['doctors', 'dentists'], true) ? 'doctor' : 'all');

        $rawStanding = strtolower(trim((string) $request->query('standing', 'all')));
        $initialStandingFilter = in_array($rawStanding, ['all', 'verified', 'pending', 'revoked', 'rejected'], true)
            ? $rawStanding
            : 'all';

        return Inertia::render('Admin/Workforce', [
            'adminPermissions' => $ctx['permissions'],
            'members' => $this->workspaceService->getMembersData($tenantId, $ctx),
            'dentists' => $this->workspaceService->getDentistsData($tenantId, $ctx),
            'invitations' => $this->workspaceService->getInvitationsData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'scheduleSummary' => $this->workspaceService->getSchedulesSummary($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
            'customRoles' => $this->workspaceService->getCustomRolesData($tenantId),
            'initialTab' => $tab,
            'initialRoleFilter' => $initialRoleFilter,
            'initialStandingFilter' => $initialStandingFilter,
        ]);
    }

    /**
     * Render Unified Staff Management Workspace (/app/admin/staff).
     */
    public function staff(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        $view = (string) $request->query('view', 'directory');
        if (! in_array($view, ['directory', 'invitations', 'matrix'], true)) {
            $view = 'directory';
        }

        return Inertia::render('Admin/Staff', [
            'adminPermissions' => $ctx['permissions'],
            'members' => $this->workspaceService->getMembersData($tenantId, $ctx),
            'invitations' => $this->workspaceService->getInvitationsData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
            'initialView' => $view,
        ]);
    }

    /**
     * Render Workforce & Doctor Schedules Workspace (/app/admin/schedules).
     */
    public function schedules(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        return Inertia::render('Admin/Schedules', [
            'adminPermissions' => $ctx['permissions'],
            'dentists' => $this->workspaceService->getDentistsData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'scheduleSummary' => $this->workspaceService->getSchedulesSummary($tenantId, $ctx),
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Authorized Management Reports Workspace (/app/admin/reports).
     */
    public function reports(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx);

        if (! ($ctx['permissions']['can_view_reports'] ?? false)) {
            if (strtolower((string) ($ctx['plan_code'] ?? '')) === 'clinic-starter') {
                abort(403, 'PLAN_UPGRADE_REQUIRED: Management reports require a Pro subscription.');
            }
            abort(403, 'UNAUTHORIZED_REPORTS: Management reporting capability is required.');
        }

        $canExport = (bool) ($ctx['permissions']['can_export_data'] ?? false);

        return Inertia::render('Admin/Reports', [
            'adminPermissions' => $ctx['permissions'],
            'reports' => $this->workspaceService->getReportsData($tenantId, $ctx),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
            'scope' => $ctx['scope'],
            'exports' => $canExport ? $this->workspaceService->getExportsData($tenantId) : [],
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
        ]);
    }

    /**
     * Render Canonical Clinic Settings (/app/admin/settings).
     */
    public function settings(Request $request): Response
    {
        return $this->preferences($request);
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
            'customRoles' => $this->workspaceService->getCustomRolesData($tenantId),
        ]);
    }

    /**
     * Render Clinic Preferences, Operations Mode & Service Fee Catalog (/app/admin/preferences).
     */
    public function preferences(Request $request): Response
    {
        [$tenantId, , $ctx] = $this->resolveAdminContext($request);
        $this->workspaceService->authorizeAdminModule($ctx, requireTenantWide: true);

        $prefs = $this->workspaceService->getPreferencesData($tenantId);

        $branches = Branch::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->orderBy('id')
            ->get(['id', 'name', 'slug', 'status']);
        $exportsData = $this->workspaceService->getExportsData($tenantId);

        return Inertia::render('Admin/Preferences', [
            'adminPermissions' => $ctx['permissions'],
            'clinicSettings' => $prefs['clinicSettings'],
            'procedureTemplates' => $prefs['procedureTemplates'],
            'seatGovernance' => $this->workspaceService->resolveTenantQuotas($tenantId),
            'branches' => $branches,
            'exports' => $exportsData['exports'] ?? [],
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
            if (strtolower((string) ($ctx['plan_code'] ?? '')) === 'clinic-starter') {
                abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic data exports require a Pro subscription.');
            }
            abort(403, 'UNAUTHORIZED_EXPORT: Data export access denied.');
        }

        return Inertia::render('Admin/Exports', [
            'adminPermissions' => $ctx['permissions'],
            'exports' => $this->workspaceService->getExportsData($tenantId),
            'branches' => $this->workspaceService->getBranchesData($tenantId, $ctx),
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
