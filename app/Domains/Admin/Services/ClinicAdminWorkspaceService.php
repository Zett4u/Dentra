<?php

namespace App\Domains\Admin\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\CustomRole;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\PaymentTransaction;
use App\Models\ProcedureTemplate;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Support\ClinicTimezone;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ClinicAdminWorkspaceService
{
    private const ADMIN_ROLES = ['org_owner', 'admin', 'branch_admin'];

    private const TENANT_WIDE_ROLES = ['org_owner', 'admin'];

    private const READ_ONLY_STATES = ['grace', 'grace_period', 'expired', 'suspended', 'none', 'cancelled'];

    private const OPEN_FOLLOW_UP_STATUSES = [
        ClinicalFollowUp::STATUS_SCHEDULED,
        ClinicalFollowUp::STATUS_CONTACTED,
        ClinicalFollowUp::STATUS_AWAITING_RESPONSE,
        ClinicalFollowUp::STATUS_CONFIRMED,
    ];

    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Resolve administrative role standing, authorized branches, and active dashboard filter scope.
     *
     * @return array<string, mixed>
     */
    public function resolveContext(User $actor, int $tenantId, ?int $activeBranchId, Request $request): array
    {
        $membership = $actor->getActiveTenantMembership($tenantId);
        $isPlatformOperator = (bool) ($actor->is_platform_operator ?? false)
            || (string) ($actor->role ?? '') === 'system';
        $role = $membership?->role ?? ($actor->role ?? 'staff');
        $isAdmin = ! $isPlatformOperator && $membership !== null && in_array($role, self::ADMIN_ROLES, true);
        $isTenantWideAdmin = ! $isPlatformOperator && $membership !== null && in_array($role, self::TENANT_WIDE_ROLES, true);

        $allTenantBranches = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->orderBy('name')
            ->get();

        $authorizedBranchIds = $isTenantWideAdmin
            ? $allTenantBranches->pluck('id')->map(fn ($id) => (int) $id)->values()->all()
            : BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->values()
                ->all();

        $authorizedBranches = $allTenantBranches
            ->filter(fn (Branch $b) => in_array((int) $b->id, $authorizedBranchIds, true))
            ->values();

        $requestedScope = (string) $request->input('scope', 'branch');
        $requestedBranchId = $request->filled('branch_id') ? $request->integer('branch_id') : null;

        if (! $isTenantWideAdmin && $isAdmin) {
            if ($requestedScope === 'tenant') {
                abort(403, 'UNAUTHORIZED_TENANT_SCOPE: Branch Managers can only inspect their assigned branch(es).');
            }
            if ($requestedBranchId !== null && ! in_array($requestedBranchId, $authorizedBranchIds, true)) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Manager lacks membership in the requested branch.');
            }
        }

        if ($requestedBranchId !== null && ! $allTenantBranches->contains('id', $requestedBranchId)) {
            abort(403, 'CROSS_TENANT_BRANCH_DENIED: Requested branch does not belong to the active clinic.');
        }

        $mode = ($isTenantWideAdmin && $requestedScope === 'tenant') ? 'tenant' : 'branch';

        $selectedBranchId = $requestedBranchId ?? $activeBranchId ?? ($authorizedBranches->first()?->id ? (int) $authorizedBranches->first()->id : null);
        if ($mode === 'branch' && $selectedBranchId !== null && ! $authorizedBranches->contains('id', $selectedBranchId)) {
            $selectedBranchId = $authorizedBranches->first()?->id ? (int) $authorizedBranches->first()->id : null;
        }

        $scopeBranchIds = $mode === 'tenant'
            ? $authorizedBranchIds
            : ($selectedBranchId ? [$selectedBranchId] : $authorizedBranchIds);

        $selectedBranch = $selectedBranchId ? $authorizedBranches->firstWhere('id', $selectedBranchId) : null;

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $planCode = $effectiveAccess->getPlanCode();
        $isStarter = in_array(strtolower($planCode), ['clinic-starter', 'dentra_starter', 'starter'], true);

        $subState = $effectiveAccess->getSubscriptionState()->value;
        $isReadOnly = $effectiveAccess->isReadOnly() || in_array($subState, self::READ_ONLY_STATES, true);

        return [
            'role' => $role,
            'is_platform_operator' => $isPlatformOperator,
            'is_admin' => $isAdmin,
            'is_tenant_wide_admin' => $isTenantWideAdmin,
            'is_read_only' => $isReadOnly,
            'plan_code' => $planCode,
            'subscription_state' => $subState,
            'has_billing' => ! $isStarter && ($effectiveAccess->hasFeature('clinic_billing') || $effectiveAccess->hasFeature('billing')),
            'has_queue' => ! $isStarter && ($effectiveAccess->hasFeature('queue') || $effectiveAccess->hasFeature('emr')),
            'authorized_branch_ids' => $authorizedBranchIds,
            'authorized_branches' => $authorizedBranches,
            'all_tenant_branches' => $allTenantBranches,
            'scope' => [
                'mode' => $mode,
                'branch_id' => $mode === 'branch' ? $selectedBranchId : null,
                'branch_name' => $mode === 'tenant' ? 'All Clinic Branches' : ($selectedBranch?->name ?? 'Selected Branch'),
                'branch_ids' => $scopeBranchIds,
                'can_toggle_tenant_scope' => $isTenantWideAdmin && $allTenantBranches->count() > 0,
            ],
            'permissions' => [
                'can_manage_team' => $isAdmin && ! $isReadOnly,
                'can_invite_staff' => $isAdmin && ! $isReadOnly,
                'can_verify_doctors' => $isTenantWideAdmin && ! $isReadOnly,
                'can_create_branches' => $isTenantWideAdmin && ! $isReadOnly,
                'can_edit_branches' => $isAdmin && ! $isReadOnly,
                'can_toggle_branches' => $isTenantWideAdmin && ! $isReadOnly,
                'can_manage_preferences' => $isTenantWideAdmin && ! $isReadOnly,
                'can_manage_roles' => $isTenantWideAdmin && ! $isReadOnly,
                'can_manage_custom_roles' => $role === 'org_owner' && ! $isReadOnly,
                'can_manage_schedules' => $isAdmin && ! $isReadOnly,
                'can_view_reports' => $isAdmin && $this->capabilityResolver->can($actor, 'reports.view', TenantContext::current(), BranchContext::current()),
                'can_export_data' => $isTenantWideAdmin && $effectiveAccess->canExport() && $effectiveAccess->hasFeature('data_export'),
            ],
        ];
    }

    /**
     * Assert the actor holds tenant-wide Clinic Administrator standing (org_owner / admin) in the active clinic.
     *
     * Used by routes/APIs that must stay administrator-only even when the caller also holds operational billing
     * capabilities (e.g. Reception with limited billing, Doctor with clinical access). Standing is resolved from
     * the server-side tenant membership, never from client-supplied role labels.
     */
    public function assertTenantWideAdmin(?User $actor, int $tenantId): void
    {
        if (! $actor) {
            abort(401, 'UNAUTHENTICATED');
        }

        $isPlatformOperator = (bool) ($actor->is_platform_operator ?? false)
            || (string) ($actor->role ?? '') === 'system';
        if ($isPlatformOperator) {
            abort(403, 'PLATFORM_OPERATOR_CLINICAL_ISOLATION: Platform operators cannot access tenant clinic administration modules.');
        }

        $membership = $actor->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, self::TENANT_WIDE_ROLES, true)) {
            abort(403, 'UNAUTHORIZED_TENANT_ADMIN: Clinic Owner or Clinic Administrator standing is required for this module.');
        }
    }

    /**
     * Assert the authenticated user holds administrative standing for a module.
     *
     * @param  array<string, mixed>  $ctx
     */
    public function authorizeAdminModule(array $ctx, bool $requireTenantWide = false): void
    {
        if ($ctx['is_platform_operator'] ?? false) {
            abort(403, 'PLATFORM_OPERATOR_CLINICAL_ISOLATION: Platform operators cannot access tenant clinic administration modules.');
        }

        if (! ($ctx['is_admin'] ?? false)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator or Branch Manager standing is required.');
        }

        if ($requireTenantWide && ! ($ctx['is_tenant_wide_admin'] ?? false)) {
            abort(403, 'UNAUTHORIZED_TENANT_ADMIN: Clinic Owner or Clinic Administrator standing is required for this module.');
        }
    }

    /**
     * Resolve tenant seat & branch quotas plus role permission matrix.
     *
     * @return array<string, mixed>
     */
    public function resolveTenantQuotas(int $tenantId): array
    {
        $sub = TenantSubscription::where('tenant_id', $tenantId)
            ->orderByDesc('id')
            ->first();

        $planCode = $sub?->plan_code ?? 'clinic-pro';
        $subState = $sub?->status instanceof SubscriptionState ? $sub->status->value : (string) ($sub?->status ?? 'active');
        $entitlements = is_array($sub?->entitlements) ? $sub->entitlements : [];

        $isProOrHigher = str_contains(strtolower($planCode), 'pro') || str_contains(strtolower($planCode), 'enterprise');

        $rawMaxUsers = $entitlements['max_users'] ?? data_get($entitlements, 'users.limit');
        $rawMaxDoctors = $entitlements['max_doctors'] ?? data_get($entitlements, 'doctors.limit');
        $rawMaxBranches = $entitlements['max_branches'] ?? data_get($entitlements, 'branches.limit');

        $maxUsers = is_numeric($rawMaxUsers) ? (int) $rawMaxUsers : ($isProOrHigher ? 25 : 5);
        $maxDoctors = is_numeric($rawMaxDoctors) ? (int) $rawMaxDoctors : ($isProOrHigher ? 10 : 2);
        $maxBranches = is_numeric($rawMaxBranches) ? (int) $rawMaxBranches : ($isProOrHigher ? 5 : 1);

        $membershipAgg = TenantMembership::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->selectRaw("COUNT(*) as total_count, COALESCE(SUM(CASE WHEN role = 'doctor' THEN 1 ELSE 0 END), 0) as doctor_count")
            ->first();
        $usedUsers = (int) ($membershipAgg?->total_count ?? 0);
        $usedDoctors = (int) ($membershipAgg?->doctor_count ?? 0);

        $inviteAgg = WorkforceInvitation::where('tenant_id', $tenantId)
            ->where('status', 'pending')
            ->where('expires_at', '>', now())
            ->selectRaw("COUNT(*) as total_count, COALESCE(SUM(CASE WHEN role = 'doctor' THEN 1 ELSE 0 END), 0) as doctor_count")
            ->first();
        $pendingCount = (int) ($inviteAgg?->total_count ?? 0);
        $pendingDoctorCount = (int) ($inviteAgg?->doctor_count ?? 0);

        $usedBranches = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->count();

        return [
            'plan_code' => $planCode,
            'subscription_state' => $subState,
            'expires_at' => $sub?->expires_at?->toIso8601String(),
            'subscription_version' => (int) ($sub?->subscription_version ?? 1),
            'last_synced_at' => $sub?->last_synced_at?->toIso8601String(),
            'grace_period_ends_at' => $sub?->grace_period_ends_at?->toIso8601String(),
            'max_users' => $maxUsers,
            'used_users' => $usedUsers,
            'pending_invitations' => $pendingCount,
            'reserved_seats' => $usedUsers + $pendingCount,
            'max_doctors' => $maxDoctors,
            'used_doctors' => $usedDoctors,
            'pending_doctor_invitations' => $pendingDoctorCount,
            'reserved_doctor_seats' => $usedDoctors + $pendingDoctorCount,
            'max_branches' => $maxBranches,
            'used_branches' => $usedBranches,
            'delegable_capabilities' => $this->buildDelegableCapabilitiesList(),
            'capability_groups' => CapabilityResolverService::groupedChecklistCatalog(),
            'protected_capabilities' => CapabilityResolverService::protectedCapabilitiesCatalog(),
            'role_permission_matrix' => [
                ['category' => 'Patient Registration & Demographics', 'org_owner' => 'Full', 'admin' => 'Full', 'branch_admin' => 'Branch', 'doctor_verified' => 'Branch', 'doctor_unverified' => 'View Only', 'receptionist' => 'Branch'],
                ['category' => 'Appointment Scheduling & Reschedule', 'org_owner' => 'Full', 'admin' => 'Full', 'branch_admin' => 'Branch', 'doctor_verified' => 'Assigned', 'doctor_unverified' => 'View Only', 'receptionist' => 'Branch'],
                ['category' => 'Follow-Up Center & Recall Emails', 'org_owner' => 'Full', 'admin' => 'Full', 'branch_admin' => 'Branch', 'doctor_verified' => 'Create & Send', 'doctor_unverified' => 'Denied', 'receptionist' => 'Branch Send'],
                ['category' => 'Live Queue & Walk-In Intake', 'org_owner' => 'Full', 'admin' => 'Full', 'branch_admin' => 'Branch', 'doctor_verified' => 'Chair Call & Complete', 'doctor_unverified' => 'Denied', 'receptionist' => 'Branch Intake'],
                ['category' => 'Doctor Command Center (DCC)', 'org_owner' => 'Denied (Unless Verified Doctor)', 'admin' => 'Denied (Unless Verified Doctor)', 'branch_admin' => 'Denied', 'doctor_verified' => 'Full Clinical Access', 'doctor_unverified' => 'Restricted (Pending PRC)', 'receptionist' => 'Denied'],
                ['category' => 'Odontogram & Dental Charting Writes', 'org_owner' => 'Denied (Unless Verified Doctor)', 'admin' => 'Denied (Unless Verified Doctor)', 'branch_admin' => 'Denied', 'doctor_verified' => 'Full Charting', 'doctor_unverified' => 'Denied', 'receptionist' => 'Denied'],
                ['category' => 'Digital Index Card & Treatment Notes', 'org_owner' => 'Read-Limited', 'admin' => 'Read-Limited', 'branch_admin' => 'Read-Limited', 'doctor_verified' => 'Full Author & Sign', 'doctor_unverified' => 'Denied', 'receptionist' => 'Read-Limited'],
                ['category' => 'Clinical Encounter Sign-Off & Prescribing', 'org_owner' => 'Never Auto-Granted', 'admin' => 'Never Auto-Granted', 'branch_admin' => 'Never', 'doctor_verified' => 'Verified PRC Required', 'doctor_unverified' => 'Blocked Until Verified', 'receptionist' => 'Never'],
                ['category' => 'Billing, Payments, Packages & Receipts', 'org_owner' => 'Full + Void', 'admin' => 'Full + Void', 'branch_admin' => 'Branch Billing', 'doctor_verified' => 'If Payment Flag Enabled', 'doctor_unverified' => 'Denied', 'receptionist' => 'Create & Collect'],
                ['category' => 'Service Catalog & Procedure Templates', 'org_owner' => 'Full', 'admin' => 'Full', 'branch_admin' => 'Branch', 'doctor_verified' => 'Manage Templates', 'doctor_unverified' => 'View Only', 'receptionist' => 'View Only'],
                ['category' => 'Staff & Doctor Administration', 'org_owner' => 'Full + Verify PRC', 'admin' => 'Full + Verify PRC', 'branch_admin' => 'Branch Staff Only', 'doctor_verified' => 'Denied (No Self-Verify)', 'doctor_unverified' => 'Denied', 'receptionist' => 'Denied'],
                ['category' => 'Branch Configuration & Switching', 'org_owner' => 'Create / Edit / All Branches', 'admin' => 'Create / Edit / All Branches', 'branch_admin' => 'Assigned Branch Edit', 'doctor_verified' => 'Switch Assigned Branches', 'doctor_unverified' => 'Assigned Branch', 'receptionist' => 'Switch Assigned Branches'],
                ['category' => 'Audit Logs & Activity History', 'org_owner' => 'Full Tenant Audit', 'admin' => 'Full Tenant Audit', 'branch_admin' => 'Branch Audit', 'doctor_verified' => 'Patient Activity', 'doctor_unverified' => 'Denied', 'receptionist' => 'Patient Activity'],
                ['category' => 'Cryptographic Data Export', 'org_owner' => 'Request & Decrypt', 'admin' => 'Request & Download', 'branch_admin' => 'Denied', 'doctor_verified' => 'Denied', 'doctor_unverified' => 'Denied', 'receptionist' => 'Denied'],
            ],
        ];
    }

    /**
     * Build the 7 real backend-driven, PHI-minimized operational dashboard datasets.
     *
     * @param  array<string, mixed>  $ctx
     * @return array<string, mixed>
     */
    public function buildDashboardOverview(int $tenantId, array $ctx): array
    {
        $tenant = Tenant::find($tenantId);
        $timezone = $tenant?->timezone ?: 'Asia/Manila';
        $currency = strtoupper((string) ($tenant?->currency ?: 'PHP'));

        $nowLocal = CarbonImmutable::now($timezone);
        $today = $nowLocal->toDateString();
        $plus7Days = $nowLocal->addDays(7)->toDateString();
        $todayStartUtc = $nowLocal->startOfDay()->utc();
        $todayEndUtc = $nowLocal->endOfDay()->utc();
        $monthStartUtc = $nowLocal->startOfMonth()->utc();

        $scopeBranchIds = $ctx['scope']['branch_ids'] ?: [0];
        $quotas = $this->resolveTenantQuotas($tenantId);

        // 1. Today's Appointments & Schedule Summary
        $todayAppts = Appointment::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $scopeBranchIds)
            ->where('appointment_day', $today)
            ->get(['id', 'status']);

        $upcoming7Days = Appointment::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $scopeBranchIds)
            ->where('appointment_day', '>', $today)
            ->where('appointment_day', '<=', $plus7Days)
            ->whereIn('status', ['pending_confirmation', 'confirmed', 'needs_reschedule'])
            ->count();

        $appointmentsSummary = [
            'today_total' => $todayAppts->count(),
            'confirmed' => $todayAppts->where('status', 'confirmed')->count(),
            'pending_confirmation' => $todayAppts->whereIn('status', ['pending_confirmation', 'needs_reschedule'])->count(),
            'in_clinic' => $todayAppts->whereIn('status', ['checked_in', 'seated'])->count(),
            'completed' => $todayAppts->where('status', 'completed')->count(),
            'cancelled_or_no_show' => $todayAppts->whereIn('status', ['cancelled', 'no_show'])->count(),
            'upcoming_7_days' => $upcoming7Days,
        ];

        // 2. Live Queue & Waiting-Room Status (entitlement-aware)
        if ($ctx['has_queue']) {
            $todayTickets = QueueTicket::where('tenant_id', $tenantId)
                ->whereIn('branch_id', $scopeBranchIds)
                ->where('queue_date', $today)
                ->get(['id', 'status', 'is_walk_in']);

            $queueSummary = [
                'entitled' => true,
                'waiting' => $todayTickets->whereIn('status', ['waiting', 'pending'])->count(),
                'in_consultation' => $todayTickets->where('status', 'current')->count(),
                'completed_today' => $todayTickets->where('status', 'done')->count(),
                'cancelled_today' => $todayTickets->where('status', 'cancelled')->count(),
                'walk_ins_today' => $todayTickets->where('is_walk_in', true)->where('status', '!=', 'cancelled')->count(),
            ];
            $queueSummary['active_tickets'] = $queueSummary['waiting'] + $queueSummary['in_consultation'];
        } else {
            $queueSummary = [
                'entitled' => false,
                'waiting' => 0,
                'in_consultation' => 0,
                'completed_today' => 0,
                'cancelled_today' => 0,
                'walk_ins_today' => 0,
                'active_tickets' => 0,
            ];
        }

        // 3. Available Doctors & Operational Staffing Standing
        $scopedUserIds = BranchMembership::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $scopeBranchIds)
            ->where('status', 'active')
            ->pluck('user_id')
            ->unique()
            ->values()
            ->all();

        $activeMembershipsQuery = TenantMembership::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->with('user');

        if ($ctx['scope']['mode'] === 'branch') {
            $activeMembershipsQuery->whereIn('user_id', $scopedUserIds ?: [0]);
        }

        $scopedMemberships = $activeMembershipsQuery->get();
        $doctorMemberships = $scopedMemberships->where('role', 'doctor');
        $staffCount = $scopedMemberships->whereIn('role', ['staff', 'branch_admin'])->count();
        $adminCount = $scopedMemberships->whereIn('role', ['org_owner', 'admin'])->count();

        $doctorIds = $doctorMemberships->pluck('user_id')->values()->all();
        $profilesByUser = DentistProfile::where('tenant_id', $tenantId)
            ->whereIn('user_id', $doctorIds ?: [0])
            ->get()
            ->keyBy('user_id');

        $verifiedDoctors = 0;
        $unverifiedDoctors = 0;
        $availableNow = 0;
        $busyOrBreak = 0;
        $onLeaveToday = 0;
        $expiringLicenses = 0;
        $doctorStandingPreview = [];

        foreach ($doctorMemberships as $dm) {
            /** @var ?User $docUser */
            $docUser = $dm->user;
            if (! $docUser) {
                continue;
            }
            /** @var ?DentistProfile $profile */
            $profile = $profilesByUser->get($dm->user_id);
            $isVerified = $profile !== null && $profile->isVerified();
            $leaveDates = is_array($profile?->leave_dates) ? $profile->leave_dates : [];
            $isOnLeave = in_array($today, $leaveDates, true);
            $queueStatus = (string) ($profile?->queue_status ?: 'available');

            if ($isVerified) {
                $verifiedDoctors++;
                if ($isOnLeave) {
                    $onLeaveToday++;
                } elseif ($queueStatus === 'available') {
                    $availableNow++;
                } elseif (in_array($queueStatus, ['busy', 'on_break'], true)) {
                    $busyOrBreak++;
                }

                if ($profile->expires_at !== null && $profile->expires_at->lessThanOrEqualTo($nowLocal->addDays(30))) {
                    $expiringLicenses++;
                }
            } else {
                $unverifiedDoctors++;
            }

            if (count($doctorStandingPreview) < 6) {
                $doctorStandingPreview[] = [
                    'user_id' => (int) $docUser->id,
                    'name' => User::formatDoctorName($docUser),
                    'specialization' => $profile?->specialization ?: 'General Dentistry',
                    'is_verified' => $isVerified,
                    'verification_status' => $profile?->verification_status ?? 'unverified',
                    'queue_status' => $isOnLeave ? 'on_leave' : $queueStatus,
                    'chair_assignment' => $profile?->chair_assignment,
                ];
            }
        }

        $doctorsAndStaffSummary = [
            'active_doctors' => $doctorMemberships->count(),
            'verified_doctors' => $verifiedDoctors,
            'unverified_doctors' => $unverifiedDoctors,
            'available_doctors_now' => $availableNow,
            'busy_or_on_break_doctors' => $busyOrBreak,
            'on_leave_today_doctors' => $onLeaveToday,
            'active_staff' => $staffCount,
            'active_admins' => $adminCount,
            'pending_invitations' => (int) ($quotas['pending_invitations'] ?? 0),
            'operational_branches' => (int) ($quotas['used_branches'] ?? 0),
            'total_active_in_scope' => $scopedMemberships->count(),
            'preview' => $doctorStandingPreview,
        ];

        // 4. Clinic Collections & Outstanding Balances (entitlement-aware, net finalized minus refunds/voids)
        if ($ctx['has_billing']) {
            $todayTxs = PaymentTransaction::where('tenant_id', $tenantId)
                ->whereIn('branch_id', $scopeBranchIds)
                ->whereBetween('recorded_at', [$todayStartUtc, $todayEndUtc])
                ->whereHas('invoice', fn ($q) => $q->whereNotIn('invoice_status', ['void', 'voided']))
                ->get(['action', 'amount']);

            $todayPaymentCount = $todayTxs->where('action', 'payment')->count();
            $todayCollected = (float) $todayTxs->where('action', 'payment')->sum('amount')
                - (float) $todayTxs->whereIn('action', ['refund', 'void', 'reversal'])->sum('amount');

            $monthTxs = PaymentTransaction::where('tenant_id', $tenantId)
                ->whereIn('branch_id', $scopeBranchIds)
                ->whereBetween('recorded_at', [$monthStartUtc, $todayEndUtc])
                ->whereHas('invoice', fn ($q) => $q->whereNotIn('invoice_status', ['void', 'voided']))
                ->get(['action', 'amount']);

            $monthCollected = (float) $monthTxs->where('action', 'payment')->sum('amount')
                - (float) $monthTxs->whereIn('action', ['refund', 'void', 'reversal'])->sum('amount');

            $openInvoices = Invoice::where('tenant_id', $tenantId)
                ->whereIn('branch_id', $scopeBranchIds)
                ->where('invoice_status', 'finalized')
                ->with(['payments' => fn ($q) => $q->select('id', 'invoice_id', 'action', 'amount')])
                ->get(['id', 'invoice_status', 'payment_status', 'total_amount', 'amount_paid', 'balance_due']);

            $outstandingBalance = 0.0;
            $openInvoicesCount = 0;
            foreach ($openInvoices as $inv) {
                $bal = max(0.0, round((float) $inv->total_amount - $inv->resolvedVerifiedPaid(), 2));
                if ($bal > 0.009) {
                    $outstandingBalance += $bal;
                    $openInvoicesCount++;
                }
            }

            $collectionsSummary = [
                'entitled' => true,
                'currency' => $currency,
                'today_collected' => round(max(0.0, $todayCollected), 2),
                'today_transactions_count' => $todayPaymentCount,
                'month_collected' => round(max(0.0, $monthCollected), 2),
                'outstanding_balance' => round($outstandingBalance, 2),
                'open_invoices_count' => $openInvoicesCount,
            ];
        } else {
            $collectionsSummary = [
                'entitled' => false,
                'currency' => $currency,
                'today_collected' => 0.0,
                'today_transactions_count' => 0,
                'month_collected' => 0.0,
                'outstanding_balance' => 0.0,
                'open_invoices_count' => 0,
            ];
        }

        // 5. Pending Follow-Ups & Recalls
        $openFollowUpsQuery = ClinicalFollowUp::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $scopeBranchIds)
            ->whereIn('status', self::OPEN_FOLLOW_UP_STATUSES);

        $pendingFollowUpsTotal = (clone $openFollowUpsQuery)->count();
        $overdueFollowUps = (clone $openFollowUpsQuery)->where('recommended_due_date', '<', $today)->count();
        $dueTodayFollowUps = (clone $openFollowUpsQuery)->where('recommended_due_date', '=', $today)->count();

        $unconfirmedNext7Days = Appointment::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $scopeBranchIds)
            ->where('appointment_day', '>=', $today)
            ->where('appointment_day', '<=', $plus7Days)
            ->where('status', 'pending_confirmation')
            ->count();

        $followUpsSummary = [
            'pending_total' => $pendingFollowUpsTotal,
            'overdue' => $overdueFollowUps,
            'due_today' => $dueTodayFollowUps,
            'unconfirmed_appointments' => $unconfirmedNext7Days,
        ];

        // 6. Real Backend Administrative Alerts
        $alerts = [];

        if ($ctx['is_read_only']) {
            $alerts[] = [
                'id' => 'subscription-read-only',
                'severity' => 'critical',
                'title' => 'Subscription in Read-Only Mode',
                'description' => "Clinic subscription is currently {$ctx['subscription_state']}. Clinical and team edits are disabled while cryptographic data exports remain available.",
                'action_label' => 'Go to Data Exports',
                'href' => '/app/admin/exports',
            ];
        }

        if ($unverifiedDoctors > 0) {
            $alerts[] = [
                'id' => 'unverified-doctors',
                'severity' => 'warning',
                'title' => "{$unverifiedDoctors} Doctor(s) Awaiting PRC Verification",
                'description' => 'Unverified clinicians cannot start encounters, update odontograms, or sign prescriptions until PRC review completes.',
                'action_label' => 'Review Credentials',
                'href' => '/app/admin/workforce?role=doctor',
            ];
        }

        if ($expiringLicenses > 0) {
            $alerts[] = [
                'id' => 'expiring-licenses',
                'severity' => 'warning',
                'title' => "{$expiringLicenses} Doctor License(s) Expiring Within 30 Days",
                'description' => 'Update PRC expiration dates in Workforce Management to avoid clinical disruption.',
                'action_label' => 'Inspect Licenses',
                'href' => '/app/admin/workforce?role=doctor',
            ];
        }

        $failedEmailsQuery = NotificationDelivery::where('tenant_id', $tenantId)
            ->where('channel', 'email')
            ->whereIn('status', ['failed_terminal', 'failed_retryable'])
            ->where('created_at', '>=', now()->subDays(7));
        if ($ctx['scope']['mode'] === 'branch') {
            $failedEmailsQuery->where(function ($q) use ($scopeBranchIds): void {
                $q->whereIn('branch_id', $scopeBranchIds)->orWhereNull('branch_id');
            });
        }
        $failedEmailCount = $failedEmailsQuery->count();
        if ($failedEmailCount > 0) {
            $alerts[] = [
                'id' => 'failed-email-deliveries',
                'severity' => 'warning',
                'title' => "{$failedEmailCount} Failed Email Delivery Notice(s)",
                'description' => 'Review bounced or failed transactional notification deliveries over the past 7 days.',
                'action_label' => 'Open Follow-Up Center',
                'href' => '/app/follow-ups',
            ];
        }

        $expiringInvitesCount = WorkforceInvitation::where('tenant_id', $tenantId)
            ->where('status', 'pending')
            ->whereBetween('expires_at', [now(), now()->addHours(48)])
            ->count();
        if ($expiringInvitesCount > 0) {
            $alerts[] = [
                'id' => 'expiring-invitations',
                'severity' => 'info',
                'title' => "{$expiringInvitesCount} Workforce Invitation(s) Expiring Soon",
                'description' => 'Pending team onboarding invitations will expire within 48 hours unless resent or accepted.',
                'action_label' => 'Manage Invitations',
                'href' => '/app/admin/invitations',
            ];
        }

        if ($quotas['reserved_seats'] >= $quotas['max_users'] || $quotas['reserved_doctor_seats'] >= $quotas['max_doctors']) {
            $alerts[] = [
                'id' => 'seat-quota-capacity',
                'severity' => 'info',
                'title' => 'Clinic Plan Seat Capacity Reached',
                'description' => "Workforce seats {$quotas['reserved_seats']}/{$quotas['max_users']} and doctors {$quotas['reserved_doctor_seats']}/{$quotas['max_doctors']} under {$quotas['plan_code']}.",
                'action_label' => 'View Team Directory',
                'href' => '/app/admin/team',
            ];
        }

        // 7. Recent Authorized Operational Activity (PHI scrubbed, branch/tenant scoped)
        $activityQuery = SecurityAuditEvent::where('tenant_id', $tenantId)
            ->with('actor')
            ->orderByDesc('id');
        if ($ctx['scope']['mode'] === 'branch') {
            $activityQuery->where(function ($q) use ($scopeBranchIds): void {
                $q->whereIn('branch_id', $scopeBranchIds)->orWhereNull('branch_id');
            });
        }

        $recentActivity = $activityQuery
            ->limit(8)
            ->get()
            ->map(function (SecurityAuditEvent $event) use ($timezone): array {
                $action = (string) $event->action;
                $actorName = $event->actor?->name ?: ($event->actor_type === 'system' ? 'System' : 'Authorized Staff');

                return [
                    'id' => (int) $event->id,
                    'action' => $action,
                    'summary' => $this->formatAuditActionSummary($action, $event->resource_type),
                    'actor_name' => $actorName,
                    'resource_type' => $event->resource_type,
                    'occurred_at' => ClinicTimezone::toIso8601($event->occurred_at ?? $event->created_at, $timezone),
                ];
            })
            ->values()
            ->all();

        return [
            'generated_at' => $nowLocal->toIso8601String(),
            'today_label' => $nowLocal->format('M j, Y'),
            'timezone' => $timezone,
            'scope' => $ctx['scope'],
            'appointments' => $appointmentsSummary,
            'queue' => $queueSummary,
            'doctors_and_staff' => $doctorsAndStaffSummary,
            'collections' => $collectionsSummary,
            'follow_ups' => $followUpsSummary,
            'alerts' => $alerts,
            'recent_activity' => $recentActivity,
            'onboarding' => $this->getOnboardingProgress($tenantId),
        ];
    }

    /**
     * Build formatted branch list (scoped to authorized branches for branch_admin).
     *
     * @param  array<string, mixed>  $ctx
     * @return array<int, array<string, mixed>>
     */
    public function getBranchesData(int $tenantId, array $ctx): array
    {
        $branches = $ctx['authorized_branches'];
        $branchIds = $branches->pluck('id')->all();

        $memberCounts = BranchMembership::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $branchIds ?: [0])
            ->where('status', 'active')
            ->selectRaw('branch_id, COUNT(*) as total')
            ->groupBy('branch_id')
            ->pluck('total', 'branch_id');

        $doctorCounts = BranchMembership::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $branchIds ?: [0])
            ->where('status', 'active')
            ->where('role', 'doctor')
            ->selectRaw('branch_id, COUNT(*) as total')
            ->groupBy('branch_id')
            ->pluck('total', 'branch_id');

        $staffCounts = BranchMembership::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $branchIds ?: [0])
            ->where('status', 'active')
            ->whereIn('role', ['staff', 'branch_admin'])
            ->selectRaw('branch_id, COUNT(*) as total')
            ->groupBy('branch_id')
            ->pluck('total', 'branch_id');

        $today = CarbonImmutable::now($ctx['timezone'] ?? 'Asia/Manila')->toDateString();

        $todayApptsCounts = Appointment::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $branchIds ?: [0])
            ->where('appointment_day', $today)
            ->selectRaw('branch_id, COUNT(*) as total')
            ->groupBy('branch_id')
            ->pluck('total', 'branch_id');

        $activeQueueCounts = QueueTicket::where('tenant_id', $tenantId)
            ->whereIn('branch_id', $branchIds ?: [0])
            ->where('queue_date', $today)
            ->whereIn('status', ['waiting', 'current', 'pending'])
            ->selectRaw('branch_id, COUNT(*) as total')
            ->groupBy('branch_id')
            ->pluck('total', 'branch_id');

        return $branches->map(function (Branch $b) use (
            $memberCounts,
            $doctorCounts,
            $staffCounts,
            $todayApptsCounts,
            $activeQueueCounts
        ): array {
            return [
                'id' => (int) $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'status' => $b->status,
                'address' => $b->address,
                'phone' => $b->phone,
                'reply_to_email' => $b->reply_to_email,
                'timezone' => $b->getTimezone(),
                'operating_hours' => $b->getOperatingHoursSummary(),
                'structured_hours' => $b->getStructuredOperatingHours(),
                'operations_mode' => $b->operations_mode ?? 'inherited',
                'max_appointments_per_hour' => $b->getMaxAppointmentsPerHour(),
                'default_appointment_duration_minutes' => $b->getDefaultAppointmentDurationMinutes(),
                'booking_interval_minutes' => $b->getBookingIntervalMinutes(),
                'min_advance_booking_minutes' => $b->getMinAdvanceBookingMinutes(),
                'max_booking_horizon_days' => $b->getMaxBookingHorizonDays(),
                'blocked_dates' => $b->getNormalizedBlockedDates(),
                'memberships_count' => (int) ($memberCounts[$b->id] ?? 0),
                'doctors_count' => (int) ($doctorCounts[$b->id] ?? 0),
                'staff_count' => (int) ($staffCounts[$b->id] ?? 0),
                'today_appointments_count' => (int) ($todayApptsCounts[$b->id] ?? 0),
                'queue_count' => (int) ($activeQueueCounts[$b->id] ?? 0),
            ];
        })->values()->all();
    }

    /**
     * Build workforce member directory for Team & Staff Matrix pages.
     *
     * @param  array<string, mixed>  $ctx
     * @return array<int, array<string, mixed>>
     */
    public function getMembersData(int $tenantId, array $ctx): array
    {
        $memberships = TenantMembership::where('tenant_id', $tenantId)
            ->with(['user', 'customRole:id,tenant_id,name,status'])
            ->orderByRaw("FIELD(role, 'org_owner', 'admin', 'branch_admin', 'doctor', 'staff')")
            ->orderBy('id')
            ->get();

        $allBranchMemberships = BranchMembership::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->get()
            ->groupBy('user_id');

        $profilesByUser = DentistProfile::where('tenant_id', $tenantId)
            ->get()
            ->keyBy('user_id');

        $recentEventsByActor = SecurityAuditEvent::where('tenant_id', $tenantId)
            ->whereNotNull('actor_id')
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->groupBy('actor_id');

        $userIds = $memberships->pluck('user_id')->unique()->filter()->all();
        $schedulesByUser = DentistSchedule::where('tenant_id', $tenantId)
            ->whereIn('dentist_user_id', $userIds ?: [0])
            ->get()
            ->groupBy('dentist_user_id');

        $externalUserIds = DB::table('external_identities')
            ->whereIn('user_id', $userIds)
            ->pluck('user_id')
            ->map(fn ($id) => (int) $id)
            ->all();
        $externalLookup = array_flip($externalUserIds);

        $tenantCtx = TenantContext::current();
        if ($tenantCtx !== null && $tenantCtx->getTenantId() !== $tenantId) {
            $tenantCtx = null;
        }
        $ambientBranchCtx = BranchContext::current();
        $authorizedBranchIds = $ctx['authorized_branch_ids'];

        $rows = [];
        foreach ($memberships as $m) {
            /** @var ?User $u */
            $u = $m->user;
            if (! $u) {
                continue;
            }

            $userBranches = $allBranchMemberships->get($u->id, collect());
            $assignedBranchIds = $userBranches->pluck('branch_id')->map(fn ($id) => (int) $id)->values()->all();

            // Branch managers only view members sharing an authorized branch assignment (or unassigned in tenant when relevant)
            if (! ($ctx['is_tenant_wide_admin'] ?? false)) {
                $overlaps = count(array_intersect($assignedBranchIds, $authorizedBranchIds)) > 0;
                if (! $overlaps) {
                    continue;
                }
            }

            /** @var ?DentistProfile $profile */
            $profile = $profilesByUser->get($u->id);
            $resolvedCaps = [];
            if ($m->status === 'active' && $tenantCtx !== null) {
                // Prevent the viewing admin's BranchContext (e.g., isOrgAdminBypass) from distorting another member's resolved capabilities.
                try {
                    BranchContext::clear();
                    $resolvedCaps = $this->capabilityResolver->resolveCapabilities($u, $tenantCtx, null);
                } finally {
                    if ($ambientBranchCtx !== null) {
                        BranchContext::set($ambientBranchCtx);
                    }
                }
            }
            $effectiveCaps = array_keys(array_filter($resolvedCaps, fn ($allowed) => (bool) $allowed));

            $recentActivity = ($recentEventsByActor->get($u->id) ?? collect())
                ->take(5)
                ->map(fn (SecurityAuditEvent $e) => [
                    'id' => (int) $e->id,
                    'action' => $e->action,
                    'created_at' => ClinicTimezone::toIso8601($e->occurred_at ?? $e->created_at),
                ])
                ->values()
                ->all();

            $hasExternal = isset($externalLookup[$u->id]);
            $hasPassword = ! empty($u->password);
            $authType = ($hasExternal && ! $hasPassword) ? 'oidc_only' : ($hasExternal ? 'hybrid' : 'local');

            $rows[] = [
                'user_id' => (int) $u->id,
                'name' => $m->role === 'doctor' ? User::formatDoctorName($u, $u->name) : $u->name,
                'first_name' => $u->first_name,
                'last_name' => $u->last_name,
                'email' => $u->email ?? ($u->getRawOriginal('email') ?? ''),
                'phone' => $u->phone,
                'workforce_code' => $m->workforce_code,
                'tenant_role' => $m->role,
                'staff_category' => $m->staff_category,
                'custom_role_id' => $m->custom_role_id ? (int) $m->custom_role_id : null,
                'custom_role_name' => $m->customRole?->name,
                'custom_role_status' => $m->customRole?->status,
                'operational_preset' => $m->operational_preset,
                'status' => $m->status,
                'suspension_reason' => $m->suspension_reason,
                'has_local_password' => $hasPassword,
                'is_oidc_only' => $hasExternal && ! $hasPassword,
                'auth_type' => $authType,
                'assigned_branch_ids' => $assignedBranchIds,
                'primary_branch_id' => $m->primary_branch_id ? (int) $m->primary_branch_id : ($assignedBranchIds[0] ?? null),
                'branch_assignments' => $userBranches->map(fn (BranchMembership $bm) => [
                    'branch_id' => (int) $bm->branch_id,
                    'role' => $bm->role,
                    'operational_preset' => $bm->operational_preset,
                    'capability_overrides' => $bm->capability_overrides ?? [],
                ])->values()->all(),
                'capability_overrides' => $m->capability_overrides ?? [],
                'effective_capabilities' => $effectiveCaps,
                'dentist_profile' => $profile ? [
                    'id' => (int) $profile->id,
                    'user_id' => (int) $u->id,
                    'name' => User::formatDoctorName($u),
                    'email' => $u->email ?? '',
                    'license_number' => (string) ($profile->license_number ?? ''),
                    'specialization' => (string) ($profile->specialization ?? 'General Dentistry'),
                    'primary_branch_id' => $profile->primary_branch_id ? (int) $profile->primary_branch_id : null,
                    'chair_assignment' => $profile->chair_assignment,
                    'verification_status' => $profile->verification_status,
                    'is_verified' => $profile->isVerified(),
                    'verified_at' => $profile->verified_at?->toIso8601String(),
                    'verified_by_name' => null,
                    'can_prescribe' => $profile->canPrescribe(),
                    'can_supervise' => (bool) $profile->can_supervise,
                    'can_collect_payments' => (bool) $profile->can_collect_payments,
                    'queue_status' => $profile->queue_status ?? 'available',
                    'expires_at' => $profile->expires_at?->format('Y-m-d'),
                    'leave_dates' => is_array($profile->leave_dates) ? $profile->leave_dates : [],
                ] : null,
                'schedules' => ($schedulesByUser->get($u->id) ?? collect())
                    ->map(fn (DentistSchedule $s) => [
                        'branch_id' => (int) $s->branch_id,
                        'mon_working' => (bool) $s->mon_working,
                        'mon_start' => (string) $s->mon_start,
                        'mon_end' => (string) $s->mon_end,
                        'tue_working' => (bool) $s->tue_working,
                        'tue_start' => (string) $s->tue_start,
                        'tue_end' => (string) $s->tue_end,
                        'wed_working' => (bool) $s->wed_working,
                        'wed_start' => (string) $s->wed_start,
                        'wed_end' => (string) $s->wed_end,
                        'thu_working' => (bool) $s->thu_working,
                        'thu_start' => (string) $s->thu_start,
                        'thu_end' => (string) $s->thu_end,
                        'fri_working' => (bool) $s->fri_working,
                        'fri_start' => (string) $s->fri_start,
                        'fri_end' => (string) $s->fri_end,
                        'sat_working' => (bool) $s->sat_working,
                        'sat_start' => (string) $s->sat_start,
                        'sat_end' => (string) $s->sat_end,
                        'sun_working' => (bool) $s->sun_working,
                        'sun_start' => (string) $s->sun_start,
                        'sun_end' => (string) $s->sun_end,
                        'lunch_start' => (string) $s->lunch_start,
                        'lunch_end' => (string) $s->lunch_end,
                        'slot_duration_minutes' => (int) $s->slot_duration_minutes,
                        'appointment_buffer_minutes' => (int) ($s->appointment_buffer_minutes ?? 0),
                        'emergency_slots_enabled' => (bool) ($s->emergency_slots_enabled ?? false),
                        'max_patients_per_day' => (int) ($s->max_patients_per_day ?? 16),
                    ])->values()->all(),
                'joined_at' => $m->joined_at?->toIso8601String(),
                'revoked_at' => $m->revoked_at?->toIso8601String(),
                'recent_activity' => $recentActivity,
            ];
        }

        return $rows;
    }

    /**
     * Build dentist profiles, credentials, schedules, and upcoming appointment counts.
     *
     * @param  array<string, mixed>  $ctx
     * @return array<int, array<string, mixed>>
     */
    public function getDentistsData(int $tenantId, array $ctx): array
    {
        $doctorMemberships = TenantMembership::where('tenant_id', $tenantId)
            ->where('role', 'doctor')
            ->where('status', 'active')
            ->with('user')
            ->get();

        $doctorIds = $doctorMemberships->pluck('user_id')->values()->all();
        $branchMemberships = BranchMembership::where('tenant_id', $tenantId)
            ->whereIn('user_id', $doctorIds ?: [0])
            ->where('status', 'active')
            ->get()
            ->groupBy('user_id');

        $profiles = DentistProfile::where('tenant_id', $tenantId)
            ->with(['verifiedBy', 'revokedBy'])
            ->get()
            ->keyBy('user_id');

        $rejectedProfileIds = $profiles
            ->filter(fn (DentistProfile $p) => $p->verification_status === 'rejected')
            ->pluck('id')
            ->values()
            ->all();
        $rejectionReasons = [];
        if (! empty($rejectedProfileIds)) {
            $rejectionEvents = SecurityAuditEvent::where('tenant_id', $tenantId)
                ->where('action', 'dentist_credentials.rejected')
                ->where('resource_type', 'dentist_profile')
                ->whereIn('resource_id', $rejectedProfileIds)
                ->orderByDesc('id')
                ->get(['resource_id', 'context']);

            foreach ($rejectionEvents as $ev) {
                $rid = (int) $ev->resource_id;
                if (! isset($rejectionReasons[$rid]) && is_array($ev->context) && ! empty($ev->context['reason'])) {
                    $rejectionReasons[$rid] = (string) $ev->context['reason'];
                }
            }
        }

        $schedulesByDoctor = DentistSchedule::where('tenant_id', $tenantId)
            ->whereIn('dentist_user_id', $doctorIds ?: [0])
            ->get()
            ->groupBy('dentist_user_id');

        $upcomingCounts = Appointment::where('tenant_id', $tenantId)
            ->whereIn('dentist_user_id', $doctorIds ?: [0])
            ->where('appointment_day', '>=', ClinicTimezone::today(null))
            ->whereIn('status', ['pending_confirmation', 'confirmed', 'checked_in', 'seated', 'needs_reschedule'])
            ->selectRaw('dentist_user_id, COUNT(*) as total')
            ->groupBy('dentist_user_id')
            ->pluck('total', 'dentist_user_id');

        $authorizedBranchIds = $ctx['authorized_branch_ids'];

        $dentists = [];
        foreach ($doctorMemberships as $dm) {
            /** @var ?User $u */
            $u = $dm->user;
            if (! $u) {
                continue;
            }

            if (! ($ctx['is_tenant_wide_admin'] ?? false)) {
                $docBranchIds = ($branchMemberships->get($u->id) ?? collect())->pluck('branch_id')->map(fn ($id) => (int) $id)->all();
                if (count(array_intersect($docBranchIds, $authorizedBranchIds)) === 0) {
                    continue;
                }
            }

            /** @var ?DentistProfile $profile */
            $profile = $profiles->get($u->id);
            $schedules = ($schedulesByDoctor->get($u->id) ?? collect())
                ->map(fn (DentistSchedule $s) => [
                    'branch_id' => (int) $s->branch_id,
                    'mon_working' => (bool) $s->mon_working,
                    'mon_start' => (string) $s->mon_start,
                    'mon_end' => (string) $s->mon_end,
                    'tue_working' => (bool) $s->tue_working,
                    'tue_start' => (string) $s->tue_start,
                    'tue_end' => (string) $s->tue_end,
                    'wed_working' => (bool) $s->wed_working,
                    'wed_start' => (string) $s->wed_start,
                    'wed_end' => (string) $s->wed_end,
                    'thu_working' => (bool) $s->thu_working,
                    'thu_start' => (string) $s->thu_start,
                    'thu_end' => (string) $s->thu_end,
                    'fri_working' => (bool) $s->fri_working,
                    'fri_start' => (string) $s->fri_start,
                    'fri_end' => (string) $s->fri_end,
                    'sat_working' => (bool) $s->sat_working,
                    'sat_start' => (string) $s->sat_start,
                    'sat_end' => (string) $s->sat_end,
                    'sun_working' => (bool) $s->sun_working,
                    'sun_start' => (string) $s->sun_start,
                    'sun_end' => (string) $s->sun_end,
                    'lunch_start' => (string) $s->lunch_start,
                    'lunch_end' => (string) $s->lunch_end,
                    'slot_duration_minutes' => (int) $s->slot_duration_minutes,
                    'appointment_buffer_minutes' => (int) ($s->appointment_buffer_minutes ?? 0),
                    'max_patients_per_day' => (int) ($s->max_patients_per_day ?? 16),
                ])
                ->values()
                ->all();

            $dentists[] = [
                'id' => (int) ($profile?->id ?? $u->id),
                'user_id' => (int) $u->id,
                'name' => User::formatDoctorName($u, $u->name),
                'email' => $u->email ?? ($u->getRawOriginal('email') ?? ''),
                'license_number' => (string) ($profile?->license_number ?? ''),
                'specialization' => (string) ($profile?->specialization ?? 'General Dentistry'),
                'primary_branch_id' => $profile?->primary_branch_id ? (int) $profile->primary_branch_id : ($dm->primary_branch_id ? (int) $dm->primary_branch_id : null),
                'chair_assignment' => $profile?->chair_assignment,
                'verification_status' => $profile?->verification_status ?? 'unverified',
                'is_verified' => $profile?->isVerified() ?? false,
                'verified_at' => $profile?->verified_at?->toIso8601String(),
                'verified_by_name' => $profile?->verifiedBy?->name ?? $profile?->revokedBy?->name,
                'rejection_reason' => ($profile && $profile->verification_status === 'rejected')
                    ? ($rejectionReasons[(int) $profile->id] ?? null)
                    : null,
                'can_prescribe' => (bool) ($profile?->canPrescribe() ?? false),
                'can_supervise' => (bool) ($profile?->can_supervise ?? false),
                'can_collect_payments' => (bool) ($profile?->can_collect_payments ?? false),
                'queue_status' => $profile?->queue_status ?? 'available',
                'expires_at' => $profile?->expires_at?->format('Y-m-d'),
                'leave_dates' => is_array($profile?->leave_dates) ? $profile->leave_dates : [],
                'schedules' => $schedules,
                'upcoming_appointments_count' => (int) ($upcomingCounts[$u->id] ?? 0),
            ];
        }

        // Include pending doctor onboarding invitations so owners see doctors in onboarding pipeline
        $pendingDoctorInvites = WorkforceInvitation::where('tenant_id', $tenantId)
            ->where('role', 'doctor')
            ->where('status', 'pending')
            ->get();

        foreach ($pendingDoctorInvites as $inv) {
            $dentists[] = [
                'id' => (int) -$inv->id,
                'user_id' => (int) -$inv->id,
                'name' => "Dr. {$inv->first_name} {$inv->last_name}",
                'email' => $inv->email,
                'license_number' => (string) ($inv->license_number ?? ''),
                'specialization' => (string) ($inv->specialization ?? 'General Dentistry'),
                'primary_branch_id' => $inv->primary_branch_id ? (int) $inv->primary_branch_id : null,
                'chair_assignment' => null,
                'verification_status' => 'invited',
                'is_verified' => false,
                'verified_at' => null,
                'verified_by_name' => null,
                'rejection_reason' => null,
                'can_prescribe' => false,
                'can_supervise' => false,
                'can_collect_payments' => false,
                'queue_status' => 'pending_invitation',
                'expires_at' => null,
                'leave_dates' => [],
                'schedules' => [],
                'upcoming_appointments_count' => 0,
                'is_pending_invitation' => true,
                'invitation_id' => (int) $inv->id,
            ];
        }

        return $dentists;
    }

    /**
     * Build workforce onboarding invitations queue (branch_admin scoped to assigned branches).
     *
     * @param  array<string, mixed>  $ctx
     * @return array<int, array<string, mixed>>
     */
    public function getInvitationsData(int $tenantId, array $ctx): array
    {
        $invitations = WorkforceInvitation::where('tenant_id', $tenantId)
            ->with(['primaryBranch', 'invitedBy', 'customRole:id,tenant_id,name,status'])
            ->orderByDesc('id')
            ->get();

        $authorizedBranchIds = $ctx['authorized_branch_ids'];

        if (! ($ctx['is_tenant_wide_admin'] ?? false)) {
            $invitations = $invitations->filter(function (WorkforceInvitation $inv) use ($authorizedBranchIds): bool {
                $branchIds = is_array($inv->branch_ids) ? array_map('intval', $inv->branch_ids) : [];
                if ($inv->primary_branch_id) {
                    $branchIds[] = (int) $inv->primary_branch_id;
                }

                return count(array_intersect($branchIds, $authorizedBranchIds)) > 0;
            })->values();
        }

        return $invitations->map(fn (WorkforceInvitation $inv) => [
            'id' => (int) $inv->id,
            'email' => (string) ($inv->email ?? $inv->email_masked ?? ''),
            'first_name' => $inv->first_name,
            'last_name' => $inv->last_name,
            'full_name' => trim("{$inv->first_name} {$inv->last_name}") ?: ($inv->email_masked ?? 'Invited Member'),
            'role' => $inv->role,
            'staff_category' => $inv->staff_category,
            'custom_role_id' => $inv->custom_role_id ? (int) $inv->custom_role_id : null,
            'custom_role_name' => $inv->customRole?->name,
            'branch_ids' => is_array($inv->branch_ids) ? array_map('intval', $inv->branch_ids) : [],
            'primary_branch_id' => $inv->primary_branch_id ? (int) $inv->primary_branch_id : null,
            'primary_branch_name' => $inv->primaryBranch?->name,
            'license_number' => $inv->license_number,
            'specialization' => $inv->specialization,
            'status' => $inv->status,
            'sent_count' => (int) $inv->sent_count,
            'last_sent_at' => $inv->last_sent_at?->toIso8601String(),
            'expires_at' => $inv->expires_at?->toIso8601String(),
            'accepted_at' => $inv->accepted_at?->toIso8601String(),
            'revoked_at' => $inv->revoked_at?->toIso8601String(),
            'invited_by_name' => $inv->invitedBy?->name ?? 'Clinic Administration',
        ])->values()->all();
    }

    /**
     * Build tenant custom checklist roles with assigned members list for Workforce Roles tab.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getCustomRolesData(int $tenantId): array
    {
        $roles = CustomRole::where('tenant_id', $tenantId)
            ->with('creator:id,first_name,last_name')
            ->orderByRaw("CASE WHEN status = 'active' THEN 0 ELSE 1 END")
            ->orderBy('name')
            ->get();

        $membersByRole = TenantMembership::where('tenant_id', $tenantId)
            ->whereNotNull('custom_role_id')
            ->whereIn('status', ['active', 'suspended'])
            ->with('user:id,first_name,last_name')
            ->get()
            ->groupBy('custom_role_id');

        return $roles->map(function (CustomRole $r) use ($membersByRole): array {
            $assigned = ($membersByRole->get($r->id) ?? collect())
                ->map(fn (TenantMembership $m) => [
                    'user_id' => (int) $m->user_id,
                    'name' => $m->user?->name ?? 'Member',
                    'tenant_role' => $m->role,
                    'status' => $m->status,
                ])
                ->values()
                ->all();

            return [
                'id' => (int) $r->id,
                'name' => $r->name,
                'slug' => $r->slug,
                'description' => $r->description,
                'permissions' => is_array($r->permissions) ? array_values($r->permissions) : [],
                'status' => $r->status,
                'created_at' => $r->created_at?->toIso8601String(),
                'updated_at' => $r->updated_at?->toIso8601String(),
                'archived_at' => $r->archived_at?->toIso8601String(),
                'creator_name' => $r->creator?->name,
                'assigned_members_count' => count($assigned),
                'assigned_members' => $assigned,
            ];
        })->values()->all();
    }

    /**
     * Flatten non-clinical delegable checklist groups from CapabilityResolverService.
     *
     * @return array<int, array<string, string>>
     */
    private function buildDelegableCapabilitiesList(): array
    {
        $flat = [];
        foreach (CapabilityResolverService::groupedChecklistCatalog() as $group) {
            if (! empty($group['clinical_workflow'])) {
                continue;
            }
            foreach ($group['capabilities'] as $cap) {
                $flat[] = [
                    'key' => $cap['key'],
                    'label' => $cap['label'],
                    'group' => $group['label'],
                ];
            }
        }

        return $flat;
    }

    /**
     * Build clinic clinical preferences & procedure template fee catalog.
     *
     * @return array<string, mixed>
     */
    public function getPreferencesData(int $tenantId): array
    {
        $tenant = Tenant::find($tenantId);

        $clinicSettings = [
            'name' => $tenant?->name ?? 'Clinic Practice',
            'timezone' => $tenant?->timezone ?? 'Asia/Manila',
            'currency' => $tenant?->currency ?? 'PHP',
            'operations_mode' => $tenant?->operations_mode ?? 'team_based',
            'reply_to_email' => $tenant?->reply_to_email,
        ];

        $procedureTemplates = ProcedureTemplate::where('tenant_id', $tenantId)
            ->orderBy('sort_order')
            ->orderBy('trigger_keyword')
            ->get()
            ->map(fn (ProcedureTemplate $pt) => [
                'id' => (int) $pt->id,
                'trigger_keyword' => $pt->trigger_keyword,
                'finding_text' => $pt->finding_text,
                'default_fee' => (float) $pt->default_fee,
                'clinical_summary' => $pt->clinical_summary,
                'tooth_number_hint' => $pt->tooth_number_hint,
                'is_active' => (bool) $pt->is_active,
            ])
            ->values()
            ->all();

        return [
            'clinicSettings' => $clinicSettings,
            'procedureTemplates' => $procedureTemplates,
        ];
    }

    /**
     * Build workforce & doctor schedule readiness metrics for /app/admin/schedules.
     *
     * @param  array<string, mixed>  $ctx
     * @return array<string, mixed>
     */
    public function getSchedulesSummary(int $tenantId, array $ctx): array
    {
        $tenant = Tenant::find($tenantId);
        $timezone = $tenant?->timezone ?: 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->toDateString();

        $dentists = $this->getDentistsData($tenantId, $ctx);
        $configuredSchedulesCount = 0;
        $onLeaveTodayCount = 0;
        $upcomingAppointmentsTotal = 0;

        foreach ($dentists as $d) {
            $configuredSchedulesCount += count($d['schedules'] ?? []);
            if (in_array($today, $d['leave_dates'] ?? [], true)) {
                $onLeaveTodayCount++;
            }
            $upcomingAppointmentsTotal += (int) ($d['upcoming_appointments_count'] ?? 0);
        }

        return [
            'today' => $today,
            'timezone' => $timezone,
            'total_doctors' => count($dentists),
            'configured_branch_schedules' => $configuredSchedulesCount,
            'on_leave_today_count' => $onLeaveTodayCount,
            'upcoming_appointments_total' => $upcomingAppointmentsTotal,
        ];
    }

    /**
     * Build authorized operational & financial management reports using canonical dashboard queries.
     *
     * @param  array<string, mixed>  $ctx
     * @return array<string, mixed>
     */
    public function getReportsData(int $tenantId, array $ctx): array
    {
        $overview = $this->buildDashboardOverview($tenantId, $ctx);
        $tenant = Tenant::find($tenantId);
        $timezone = $tenant?->timezone ?: 'Asia/Manila';
        $currency = strtoupper((string) ($tenant?->currency ?: 'PHP'));

        $nowLocal = CarbonImmutable::now($timezone);
        $today = $nowLocal->toDateString();
        $todayEndUtc = $nowLocal->endOfDay()->utc();
        $monthStartUtc = $nowLocal->startOfMonth()->utc();
        $last30DaysUtc = $nowLocal->subDays(30)->startOfDay()->utc();

        $scopeBranchIds = $ctx['scope']['branch_ids'] ?: [0];
        $branches = $ctx['authorized_branches']
            ->filter(fn (Branch $b) => in_array((int) $b->id, $scopeBranchIds, true))
            ->values();

        $branchBreakdown = $branches->map(function (Branch $branch) use (
            $tenantId,
            $today,
            $todayEndUtc,
            $monthStartUtc,
            $ctx
        ): array {
            $bId = (int) $branch->id;
            $todayAppts = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $bId)
                ->where('appointment_day', $today)
                ->count();

            $activeQueue = $ctx['has_queue']
                ? QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $bId)
                    ->where('queue_date', $today)
                    ->whereIn('status', ['waiting', 'serving', 'in_consultation'])
                    ->count()
                : null;

            $monthCollected = null;
            $outstandingBalance = null;
            if ($ctx['has_billing']) {
                $branchMonthTxs = PaymentTransaction::where('tenant_id', $tenantId)
                    ->where('branch_id', $bId)
                    ->whereBetween('recorded_at', [$monthStartUtc, $todayEndUtc])
                    ->whereHas('invoice', fn ($q) => $q->whereNotIn('invoice_status', ['void', 'voided']))
                    ->get(['action', 'amount']);

                $monthCollected = round(max(0.0,
                    (float) $branchMonthTxs->where('action', 'payment')->sum('amount')
                    - (float) $branchMonthTxs->whereIn('action', ['refund', 'void', 'reversal'])->sum('amount')
                ), 2);

                $branchOpenInvs = Invoice::where('tenant_id', $tenantId)
                    ->where('branch_id', $bId)
                    ->where('invoice_status', 'finalized')
                    ->with(['payments' => fn ($q) => $q->select('id', 'invoice_id', 'action', 'amount')])
                    ->get(['id', 'total_amount', 'amount_paid']);

                $outstandingBalance = round($branchOpenInvs->sum(
                    fn ($inv) => max(0.0, round((float) $inv->total_amount - $inv->resolvedVerifiedPaid(), 2))
                ), 2);
            }

            $pendingFollowUps = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $bId)
                ->whereIn('status', self::OPEN_FOLLOW_UP_STATUSES)
                ->count();

            $branchStaffCount = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $bId)
                ->where('status', 'active')
                ->count();

            return [
                'branch_id' => $bId,
                'branch_name' => $branch->name,
                'status' => $branch->status,
                'today_appointments' => $todayAppts,
                'active_queue' => $activeQueue,
                'month_collected' => $monthCollected,
                'outstanding_balance' => $outstandingBalance,
                'pending_follow_ups' => $pendingFollowUps,
                'active_workforce' => $branchStaffCount,
            ];
        })->values()->all();

        $deliveryQuery = NotificationDelivery::where('tenant_id', $tenantId)
            ->where(function ($q) use ($scopeBranchIds) {
                $q->whereIn('branch_id', $scopeBranchIds)->orWhereNull('branch_id');
            })
            ->where('created_at', '>=', $last30DaysUtc);

        $notificationHealth = [
            'sent_30d' => (clone $deliveryQuery)->where('status', 'sent')->count(),
            'failed_30d' => (clone $deliveryQuery)->where('status', 'failed')->count(),
        ];

        return [
            'generated_at' => $nowLocal->toIso8601String(),
            'currency' => $currency,
            'overview' => $overview,
            'branch_breakdown' => $branchBreakdown,
            'notification_health' => $notificationHealth,
            'entitlements' => [
                'has_billing' => (bool) $ctx['has_billing'],
                'has_queue' => (bool) $ctx['has_queue'],
                'can_export_data' => (bool) ($ctx['permissions']['can_export_data'] ?? false),
            ],
        ];
    }

    /**
     * Build cryptographic export archive list.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getExportsData(int $tenantId): array
    {
        return DataExport::where('tenant_id', $tenantId)
            ->with('branch')
            ->orderByDesc('id')
            ->limit(25)
            ->get()
            ->map(fn (DataExport $exp) => [
                'id' => (int) $exp->id,
                'status' => $exp->status,
                'scope' => $exp->scope ?? 'business',
                'branch_id' => $exp->branch_id ? (int) $exp->branch_id : null,
                'branch_name' => $exp->branch?->name,
                'checksum' => $exp->checksum,
                'file_size_bytes' => $exp->file_size_bytes,
                'created_at' => $exp->created_at?->toIso8601String(),
                'completed_at' => $exp->completed_at?->toIso8601String(),
                'download_url' => route('app.foundation.exports.download', ['export' => $exp->id]),
            ])
            ->values()
            ->all();
    }

    private function formatAuditActionSummary(string $action, ?string $resourceType): string
    {
        $map = [
            'branch.created' => 'New operational branch provisioned',
            'branch.updated' => 'Operational branch settings updated',
            'clinic.operations_mode.updated' => 'Clinic operations workflow mode updated',
            'clinic.preferences.updated' => 'Clinic clinical charting preferences updated',
            'clinic.branding.updated' => 'Clinic branding logo uploaded',
            'clinic.branding.removed' => 'Clinic branding logo removed',
            'workforce.invitation.sent' => 'Workforce onboarding invitation sent',
            'workforce.invitation.resent' => 'Workforce invitation email resent',
            'workforce.invitation.revoked' => 'Workforce invitation revoked',
            'workforce.member.updated' => 'Team member profile and permissions updated',
            'workforce.member.suspended' => 'Team member access suspended',
            'workforce.member.restored' => 'Team member access restored',
            'workforce.member.revoked' => 'Team member clinic membership revoked',
            'workforce.branch.assigned' => 'Team member assigned to branch',
            'workforce.branch.unassigned' => 'Team member removed from branch',
            'dentist_credentials.updated' => 'Doctor PRC license and privileges updated',
            'dentist_credentials.verified' => 'Doctor PRC credentials verified (admin review)',
            'dentist_credentials.rejected' => 'Doctor PRC credentials rejected',
            'dentist_credentials.revoked' => 'Doctor clinical standing revoked',
            'dentist_schedule.updated' => 'Doctor weekly branch schedule updated',
            'custom_role.created' => 'Custom checklist role created',
            'custom_role.updated' => 'Custom checklist role permissions updated',
            'custom_role.duplicated' => 'Custom checklist role duplicated',
            'custom_role.archived' => 'Custom checklist role archived',
            'custom_role.restored' => 'Custom checklist role restored',
            'workforce.custom_role.assigned' => 'Custom checklist role assigned to team member',
            'workforce.custom_role.removed' => 'Custom checklist role removed from team member',
            'workforce.capability_overrides.updated' => 'Individual permission additions/restrictions updated',
        ];

        if (isset($map[$action])) {
            return $map[$action];
        }

        $clean = str_replace(['.', '_'], ' ', $action);
        $resource = $resourceType ? str_replace('_', ' ', $resourceType) : 'record';

        return ucfirst($clean)." ({$resource})";
    }

    /**
     * Compute real, persisted clinic setup & onboarding progress.
     *
     * @return array{
     *     is_complete: bool,
     *     admin_setup_complete: bool,
     *     clinical_readiness_complete: bool,
     *     readiness_status_label: string,
     *     completed_count: int,
     *     total_steps: int,
     *     completion_percent: int,
     *     steps: array<int, array{
     *         id: string,
     *         title: string,
     *         description: string,
     *         is_completed: bool,
     *         is_blocked: bool,
     *         blocked_reason: ?string,
     *         missing_reason: ?string,
     *         cta_label: string,
     *         cta_href: string
     *     }>
     * }
     */
    public function getOnboardingProgress(int $tenantId): array
    {
        $tenant = Tenant::find($tenantId);
        $branches = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->get();
        $activeBranches = $branches->where('status', 'active');
        $prefs = is_array($tenant?->clinical_preferences) ? $tenant->clinical_preferences : [];

        // Step 1: Clinic Profile (do not treat seeded default timezone alone as configured)
        $hasProfile = $tenant
            && ! empty($tenant->name)
            && ! empty($tenant->timezone)
            && (! empty($tenant->reply_to_email) || ! empty($prefs['profile_completed_at']));

        // Step 2: Clinic Branding
        $hasBranding = $tenant && ! empty($tenant->logo_url);

        // Step 3: Branches & Operating Hours
        $hasBranchesAndHours = $activeBranches->isNotEmpty() && $activeBranches->contains(function (Branch $b) {
            $hours = $b->operating_hours;

            return (is_array($hours) && count($hours) > 0) || (is_string($hours) && trim($hours) !== '');
        });

        // Step 4: Invite Team Members
        $workforceCount = TenantMembership::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->count();
        $invitationCount = WorkforceInvitation::where('tenant_id', $tenantId)
            ->whereIn('status', ['pending', 'accepted'])
            ->count();
        $hasTeamMembers = ($workforceCount > 1) || ($invitationCount > 0);

        // Step 5: Verify Doctors (only active verified dentists qualify)
        $verifiedDoctorUserIds = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('verification_status', 'verified')
            ->where('status', 'active')
            ->pluck('user_id')
            ->values()
            ->all();
        $hasVerifiedDoctors = count($verifiedDoctorUserIds) >= 1;

        // Step 6: Configure Schedules (at least one verified doctor must have an active working day shift)
        $schedulesCount = empty($verifiedDoctorUserIds)
            ? 0
            : DentistSchedule::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereIn('dentist_user_id', $verifiedDoctorUserIds)
                ->where(function ($q): void {
                    $q->where('mon_working', true)
                        ->orWhere('tue_working', true)
                        ->orWhere('wed_working', true)
                        ->orWhere('thu_working', true)
                        ->orWhere('fri_working', true)
                        ->orWhere('sat_working', true)
                        ->orWhere('sun_working', true);
                })
                ->count();
        $hasSchedules = $schedulesCount >= 1;

        // Step 7: Review Clinic Readiness (distinguishes administrative setup from clinical readiness)
        $adminSetupComplete = $hasProfile && $hasBranding && $hasBranchesAndHours && $hasTeamMembers;
        $clinicalReadinessComplete = $hasVerifiedDoctors && $hasSchedules;
        $isReady = $adminSetupComplete && $clinicalReadinessComplete;

        $readinessStatusLabel = $isReady
            ? 'Ready for Patients'
            : ($adminSetupComplete
                ? 'Office Setup Complete · Needs Doctor Verification'
                : 'Setup in Progress');

        $steps = [
            [
                'id' => 'profile',
                'title' => 'Clinic Profile',
                'description' => 'Add your clinic name, contact email, time zone, and default settings.',
                'is_completed' => (bool) $hasProfile,
                'is_blocked' => false,
                'blocked_reason' => null,
                'missing_reason' => $hasProfile ? null : 'Add your clinic contact email, time zone, and address in settings.',
                'cta_label' => 'Edit Profile',
                'cta_href' => '/app/admin/preferences',
            ],
            [
                'id' => 'branding',
                'title' => 'Clinic Branding',
                'description' => 'Add your clinic logo for queue screens, appointment headers, and receipts.',
                'is_completed' => (bool) $hasBranding,
                'is_blocked' => false,
                'blocked_reason' => null,
                'missing_reason' => $hasBranding ? null : 'Upload a PNG, JPG, or WebP logo file.',
                'cta_label' => 'Upload Logo',
                'cta_href' => '/app/admin/preferences',
            ],
            [
                'id' => 'branches_hours',
                'title' => 'Branches & Operating Hours',
                'description' => 'Add your clinic locations and set opening hours for each branch.',
                'is_completed' => (bool) $hasBranchesAndHours,
                'is_blocked' => false,
                'blocked_reason' => null,
                'missing_reason' => $hasBranchesAndHours ? null : 'Add at least one active branch with weekly opening hours.',
                'cta_label' => 'Manage Branches',
                'cta_href' => '/app/admin/branches',
            ],
            [
                'id' => 'team',
                'title' => 'Invite Team Members',
                'description' => 'Invite your dentists, receptionists, and staff to their accounts.',
                'is_completed' => (bool) $hasTeamMembers,
                'is_blocked' => false,
                'blocked_reason' => null,
                'missing_reason' => $hasTeamMembers ? null : 'Invite at least one dentist or receptionist to your clinic.',
                'cta_label' => 'Invite Staff',
                'cta_href' => '/app/admin/staff',
            ],
            [
                'id' => 'verify_doctors',
                'title' => 'Verify Doctors',
                'description' => 'Confirm PRC dental license numbers and credentials for your attending dentists.',
                'is_completed' => (bool) $hasVerifiedDoctors,
                'is_blocked' => false,
                'blocked_reason' => null,
                'missing_reason' => $hasVerifiedDoctors ? null : 'Review and approve the PRC dental license for at least one dentist.',
                'cta_label' => 'Verify Doctors',
                'cta_href' => '/app/admin/workforce?role=doctor',
            ],
            [
                'id' => 'schedules',
                'title' => 'Configure Schedules',
                'description' => 'Set weekly working shifts and chair assignments for your verified dentists.',
                'is_completed' => (bool) $hasSchedules,
                'is_blocked' => ! $hasVerifiedDoctors,
                'blocked_reason' => ! $hasVerifiedDoctors ? 'Verify at least one dentist before configuring clinical working shifts.' : null,
                'missing_reason' => $hasSchedules ? null : 'Set weekly working hours and shifts for a verified dentist.',
                'cta_label' => 'Set Schedules',
                'cta_href' => '/app/admin/schedules',
            ],
            [
                'id' => 'readiness',
                'title' => 'Review Clinic Readiness',
                'description' => 'Make sure appointments, reception queue, and billing are ready for patient visits.',
                'is_completed' => (bool) $isReady,
                'is_blocked' => ! $clinicalReadinessComplete,
                'blocked_reason' => ! $clinicalReadinessComplete ? 'Verify and schedule at least one dentist before opening clinic operations.' : null,
                'missing_reason' => $isReady ? null : 'Finish the setup and doctor verification steps above to start taking patients.',
                'cta_label' => 'Open Reception',
                'cta_href' => '/app/reception',
            ],
        ];

        $completedCount = count(array_filter($steps, fn ($s) => $s['is_completed']));
        $totalSteps = count($steps);

        return [
            'is_complete' => $completedCount === $totalSteps,
            'admin_setup_complete' => $adminSetupComplete,
            'clinical_readiness_complete' => $clinicalReadinessComplete,
            'readiness_status_label' => $readinessStatusLabel,
            'completed_count' => $completedCount,
            'total_steps' => $totalSteps,
            'completion_percent' => (int) round(($completedCount / $totalSteps) * 100),
            'steps' => $steps,
        ];
    }
}
