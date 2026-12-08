<?php

namespace App\Domains\Navigation\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\Request;

class NavigationCapabilityModel
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Build dynamic navigation structure based on Effective Capability and Subscription State.
     *
     * @return array{
     *     banner: ?array{type: string, message: string, action_label: ?string, action_route: ?string},
     *     is_read_only: bool,
     *     subscription_state: string,
     *     items: array<int, array{id: string, label: string, icon: string, route: string, enabled: bool, badge: ?string, children?: array}>
     * }
     */
    public function buildNavigation(
        User $user,
        TenantContext $tenantContext,
        ?BranchContext $branchContext = null,
        ?array $preResolvedCapabilities = null,
        ?array $preResolvedEffectiveAccess = null
    ): array {
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantContext->getTenantId());
        $subState = $effectiveAccess->getSubscriptionState();
        $isReadOnly = $subState->isReadOnlyMode();

        // 1. Determine System Status Banner
        $banner = match ($subState) {
            SubscriptionState::EXPIRED => [
                'type' => 'danger',
                'message' => 'Subscription expired. System is running in Read-Only Mode. Data Export and Record Viewing remain available.',
                'action_label' => 'Renew Subscription',
                'action_route' => 'subscription.renew',
            ],
            SubscriptionState::SUSPENDED => [
                'type' => 'danger',
                'message' => 'Subscription suspended. Operational writes are disabled. Clinical record viewing and data export remain available.',
                'action_label' => 'Resolve Suspension',
                'action_route' => 'subscription.renew',
            ],
            SubscriptionState::CANCELLED => [
                'type' => 'danger',
                'message' => 'Subscription cancelled. Service terminated.',
                'action_label' => 'Reactivate Plan',
                'action_route' => 'subscription.renew',
            ],
            SubscriptionState::GRACE_PERIOD => [
                'type' => 'warning',
                'message' => 'Your subscription has ended and is currently in Grace Period. Operational write access remains active.',
                'action_label' => 'Pay Now',
                'action_route' => 'subscription.renew',
            ],
            SubscriptionState::EXPIRING => [
                'type' => 'info',
                'message' => 'Subscription expiring soon. Renew to avoid disruption.',
                'action_label' => 'Extend Plan',
                'action_route' => 'subscription.renew',
            ],
            SubscriptionState::TRIAL => [
                'type' => 'notice',
                'message' => 'Free Trial Active.',
                'action_label' => 'Upgrade',
                'action_route' => 'subscription.upgrade',
            ],
            default => null,
        };

        // 2. Resolve capability map once (PERF-01)
        $capabilities = $preResolvedCapabilities ?? $this->capabilityResolver->resolveCapabilities($user, $tenantContext, $branchContext);
        $can = static fn (string $cap): bool => ! empty($capabilities[$cap]);

        // 3. Assemble dynamic navigation items
        $items = [];

        // Dashboard
        $items[] = [
            'id' => 'dashboard',
            'label' => 'Dashboard',
            'icon' => 'home',
            'route' => 'dashboard',
            'enabled' => true,
            'badge' => null,
        ];

        // Patients
        if ($can('patients.view')) {
            $items[] = [
                'id' => 'patients',
                'label' => 'Patients',
                'icon' => 'users',
                'route' => 'patients.index',
                'enabled' => true,
                'can_create' => $can('patients.create'),
                'badge' => $isReadOnly ? 'Read Only' : null,
            ];
        }

        // Appointments
        if ($can('queue.view') || $can('appointments.create')) {
            $items[] = [
                'id' => 'appointments',
                'label' => 'Appointments & Queue',
                'icon' => 'calendar',
                'route' => 'appointments.index',
                'enabled' => true,
                'can_create' => $can('appointments.create'),
                'badge' => $isReadOnly ? 'Read Only' : null,
            ];
        }

        // Clinical Records
        if ($can('clinical_records.read')) {
            $items[] = [
                'id' => 'clinical_records',
                'label' => 'Clinical Records',
                'icon' => 'file-text',
                'route' => 'clinical.records.index',
                'enabled' => true,
                'can_write' => $can('clinical_records.write'),
                'badge' => $isReadOnly ? 'Read Only' : null,
            ];
        }

        // Billing
        if ($can('billing.view')) {
            $items[] = [
                'id' => 'billing',
                'label' => 'Billing & Invoices',
                'icon' => 'credit-card',
                'route' => 'billing.invoices.index',
                'enabled' => true,
                'can_write' => $can('billing.write'),
                'badge' => $isReadOnly ? 'Read Only' : null,
            ];
        }

        // Reports
        if ($can('reports.view')) {
            $items[] = [
                'id' => 'reports',
                'label' => 'Reports',
                'icon' => 'bar-chart',
                'route' => 'reports.index',
                'enabled' => true,
                'badge' => null,
            ];
        }

        // Data Export (Guaranteed even if expired)
        if ($can('data.export')) {
            $items[] = [
                'id' => 'data_export',
                'label' => 'Data Export & Portability',
                'icon' => 'download',
                'route' => 'exports.index',
                'enabled' => true,
                'badge' => 'Portability',
            ];
        }

        // Settings / Administration
        if ($can('settings.manage') || $can('users.manage')) {
            $items[] = [
                'id' => 'settings',
                'label' => 'Clinic Settings',
                'icon' => 'settings',
                'route' => 'settings.index',
                'enabled' => ! $isReadOnly,
                'badge' => $isReadOnly ? 'Locked' : null,
            ];
        }

        return [
            'banner' => $banner,
            'is_read_only' => $isReadOnly,
            'subscription_state' => $subState->value,
            'items' => $items,
            'effective_access' => $preResolvedEffectiveAccess ?? $this->buildEffectiveAccess($user, $tenantContext, $branchContext, $capabilities),
        ];
    }

    /**
     * Build one authoritative server-side effective-access projection for the frontend.
     *
     * Combines:
     * - Verified Central subscription state & plan entitlements
     * - Local clinic (tenant) membership & role
     * - Active branch membership & role
     * - Operational capability grants & overrides
     * - Historical read-only continuity permissions
     * - Verified professional clinical authority (DentistProfile)
     *
     * @return array<string, mixed>
     */
    public function buildEffectiveAccess(
        User $user,
        TenantContext $tenantContext,
        ?BranchContext $branchContext = null,
        ?array $preResolvedCapabilities = null
    ): array {
        $tenantId = $tenantContext->getTenantId();
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $subState = $effectiveAccess->getSubscriptionState();
        $planCode = $effectiveAccess->getPlanCode();
        $entitlements = $effectiveAccess->getEntitlements();

        $isReadOnly = $subState->isReadOnlyMode();
        $isOperational = $subState->allowsOperationalWrites();
        $canExport = $subState->allowsDataExport();

        $membership = $this->resolveActiveTenantMembership($user, $tenantId);
        $tenantRole = $membership?->role ?? $tenantContext->getRole();
        $branchRole = $branchContext?->getRole() ?? $tenantRole;
        $effectiveRole = $tenantRole ?: ($branchRole ?: 'staff');
        $staffCategory = $membership?->staff_category ?: null;

        $isWorkforce = in_array($effectiveRole, ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff'], true);
        $isAdminRole = in_array($effectiveRole, ['org_owner', 'admin', 'branch_admin'], true);
        $isTenantWideAdminRole = in_array($effectiveRole, ['org_owner', 'admin'], true);
        $tenantOperationsMode = $tenantContext?->getOperationsMode()
            ?: ($tenantContext?->getTenant()?->operations_mode ?? 'team_based');
        $branchOperationsMode = $branchContext?->getOperationsMode();
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited')
            ? $branchOperationsMode
            : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        // Option A: Professional verification requires an active, verified PRC DentistProfile (never solo_practice or admin role)
        $isVerifiedDentist = $user->isVerifiedDentist($tenantId);

        $capabilities = $preResolvedCapabilities ?? $this->capabilityResolver->resolveCapabilities($user, $tenantContext, $branchContext);
        $can = static fn (string $cap): bool => ! empty($capabilities[$cap]);

        // Historical read-only continuity for Patient Directory:
        // Active clinics require patients.list; read-only expired/suspended clinics allow workforce with patients.view.
        $canReadPatients = $can('patients.list') || ($isReadOnly && $isWorkforce && $can('patients.view'));
        $canReadAppointments = $can('appointments.view') || $can('appointments.create');
        $canManageQueue = $isOperational && $can('queue.manage');
        $branchMembership = ($branchContext !== null)
            ? $user->getActiveBranchMembership($tenantId, $branchContext->getBranchId())
            : null;
        $effectivePreset = $branchMembership?->operational_preset ?: $membership?->operational_preset;
        if ($effectivePreset === null && $isSoloPractice && in_array($effectiveRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            $effectivePreset = CapabilityResolverService::PRESET_SOLO_PRACTICE_ALL_IN_ONE;
        }

        $hasEmrFeature = $effectiveAccess->hasFeature('emr');
        $hasQueueFeature = $effectiveAccess->hasFeature('queue') || $hasEmrFeature;
        $hasBillingFeature = $effectiveAccess->hasFeature('clinic_billing') || $effectiveAccess->hasFeature('billing');
        $hasAllInOneAccess = ($effectivePreset === CapabilityResolverService::PRESET_SOLO_PRACTICE_ALL_IN_ONE) || $isSoloPractice;
        $adminCanSeeReception = $isAdminRole && $hasAllInOneAccess && $hasQueueFeature;
        $adminCanSeeDcc = $isAdminRole && ($hasAllInOneAccess || $isVerifiedDentist) && $hasEmrFeature;

        $isReceptionEligible = ($effectiveRole === 'staff')
            || $adminCanSeeReception
            || ($effectiveRole === 'doctor' && ($effectivePreset === CapabilityResolverService::PRESET_SOLO_PRACTICE_ALL_IN_ONE || $canManageQueue));
        $canReadQueue = $hasQueueFeature && $isReceptionEligible && ($canManageQueue || ($isReadOnly && $can('queue.view')));
        $canReadClinical = $hasEmrFeature
            && $isWorkforce
            && ($can('clinical_records.read') || $can('visits.open'));
        $canReadBilling = $hasBillingFeature && ($can('billing.view') || $can('billing.write') || $can('billing.process_payment'));
        $canReadReports = $can('reports.view') && $effectiveAccess->hasFeature('reports');
        $canExportData = $canExport && $can('data.export') && $effectiveAccess->hasFeature('data_export');
        $canReadFollowUp = $canReadAppointments || $can('reminders.manage') || ($isReadOnly && $isWorkforce && $can('patients.view'));
        $canReadAdmin = $isAdminRole || $can('settings.manage') || $can('users.manage') || $can('branches.manage') || $can('data.export');
        $canReadAudit = $isAdminRole || $can('settings.manage');

        $normalizedEntitlements = [];
        if (is_array($entitlements)) {
            foreach ($entitlements as $key => $val) {
                if (is_int($key) && is_string($val) && $val !== '') {
                    $normalizedEntitlements[] = $val;
                } elseif (is_string($key) && ($val === true || $val === 1) && ! str_starts_with($key, 'max_')) {
                    $normalizedEntitlements[] = $key;
                }
            }
            $normalizedEntitlements = array_values(array_unique($normalizedEntitlements));
        }

        return [
            'subscription_state' => $subState->value,
            'plan_code' => $planCode,
            'version' => (int) ($effectiveAccess->getVersion() ?? 0),
            'operations_mode' => $effectiveMode,
            'entitlements' => $normalizedEntitlements,
            'role' => $effectiveRole,
            'branch_role' => $branchRole,
            'staff_category' => $staffCategory,
            'is_workforce' => $isWorkforce,
            'is_admin' => $isAdminRole,
            'is_verified_dentist' => $isVerifiedDentist,
            'is_operational' => $isOperational,
            'is_read_only' => $isReadOnly,
            'can_export' => $canExport && $can('data.export'),
            'can_renew' => in_array($effectiveRole, ['org_owner', 'admin'], true),
            'canRead' => $isWorkforce,
            'canCreate' => $isOperational && ($can('patients.create') || $can('appointments.create') || $can('billing.write')),
            'canUpdate' => $isOperational && ($can('patients.edit') || $can('appointments.reschedule') || $can('billing.write')),
            'canSend' => $isOperational && ($can('reminders.email') || $can('reminders.manage') || $can('billing.write') || $can('billing.process_payment')),
            'canVoid' => $isOperational && $can('billing.void_invoice'),
            'actions' => [
                'canRead' => $isWorkforce,
                'canCreate' => $isOperational && ($can('patients.create') || $can('appointments.create') || $can('billing.write')),
                'canUpdate' => $isOperational && ($can('patients.edit') || $can('appointments.reschedule') || $can('billing.write')),
                'canSend' => $isOperational && ($can('reminders.email') || $can('reminders.manage') || $can('billing.write') || $can('billing.process_payment')),
                'canVoid' => $isOperational && $can('billing.void_invoice'),
                'canCreatePackage' => $isOperational && $isTenantWideAdminRole && $can('billing.write'),
                'canEditPackage' => $isOperational && $isTenantWideAdminRole && $can('billing.write'),
                'canArchivePackage' => $isOperational && $isTenantWideAdminRole && $can('billing.write'),
                'canCreatePatient' => $isOperational && $can('patients.create'),
                'canEditPatient' => $isOperational && $can('patients.edit'),
                'canCreateAppointment' => $isOperational && $can('appointments.create'),
                'canRescheduleAppointment' => $isOperational && $can('appointments.reschedule'),
                'canCancelAppointment' => $isOperational && $can('appointments.cancel'),
                'canCheckIn' => $isOperational && $can('queue.manage'),
                'canCallNext' => $isOperational && $can('queue.manage'),
                'canWriteClinical' => $isOperational && $can('clinical_records.write'),
                'canSignClinical' => $isOperational && $can('clinical_records.sign'),
                'canSendFollowUp' => $isOperational && ($can('reminders.email') || $can('reminders.manage')),
                'canSendTransactionalEmail' => $isOperational && ($can('billing.process_payment') || $can('billing.write') || $can('reminders.email')),
                'canCreateInvoice' => $isOperational && $can('billing.write'),
                'canRecordPayment' => $isOperational && $can('billing.process_payment'),
                'canInviteStaff' => $isOperational && $can('users.manage'),
                'canManageSettings' => $isOperational && ($can('settings.manage') || $can('branches.manage')),
                'patients_view' => $canReadPatients,
                'patients_create' => $isOperational && $can('patients.create'),
                'patients_edit' => $isOperational && $can('patients.edit'),
                'patients_archive' => $isOperational && $can('patients.archive'),
                'appointments_view' => $canReadAppointments,
                'appointments_create' => $isOperational && $can('appointments.create'),
                'appointments_reschedule' => $isOperational && $can('appointments.reschedule'),
                'appointments_cancel' => $isOperational && $can('appointments.cancel'),
                'appointments_manage_status' => $isOperational && $can('appointments.manage_status'),
                'queue_view' => $canReadQueue,
                'queue_manage' => $isOperational && $can('queue.manage'),
                'clinical_read' => $canReadClinical,
                'clinical_write' => $isOperational && $can('clinical_records.write'),
                'clinical_sign' => $isOperational && $can('clinical_records.sign'),
                'followup_view' => $canReadFollowUp,
                'followup_manage' => $isOperational && ($can('reminders.manage') || $can('appointments.manage_status') || $can('clinical_records.write')),
                'followup_send' => $isOperational && ($can('reminders.email') || $can('reminders.manage')),
                'packages_view' => $canReadBilling,
                'packages_manage' => $isOperational && $isTenantWideAdminRole && $can('billing.write'),
                'package_catalog_manage' => $isOperational && $isTenantWideAdminRole,
                'billing_view' => $canReadBilling,
                'billing_create' => $isOperational && $can('billing.write'),
                'billing_payment' => $isOperational && $can('billing.process_payment'),
                'billing_send_receipt' => $isOperational && ($can('billing.process_payment') || $can('billing.write') || $can('reminders.email')),
                'billing_void' => $isOperational && $can('billing.void_invoice'),
                'team_manage' => $isOperational && ($can('users.manage') || $can('branches.manage') || $can('settings.manage')),
                'data_export' => $canExport && $can('data.export'),
            ],
            'modules' => [
                'dashboard' => $isWorkforce,
                'reception' => $canReadQueue,
                'dcc' => $canReadClinical || ($isAdminRole && $adminCanSeeDcc),
                'calendar' => $canReadAppointments,
                'follow_up' => $canReadFollowUp,
                'patients' => $canReadPatients,
                // `packages` = patient-facing package information (enrollment, balances) — billing-capability based.
                'packages' => $canReadBilling,
                // `package_management` = administrator-only "Clinic Packages & Services" console (package + service fee catalog).
                'package_management' => $isTenantWideAdminRole && $hasBillingFeature,
                'billing' => $canReadBilling,
                'admin' => $canReadAdmin,
                'reports' => $canReadReports,
                'exports' => $canExportData,
                'audit' => $canReadAudit,
            ],
        ];
    }

    /**
     * Resolve active tenant membership with safe request-scoped memoization on GET/HEAD requests.
     */
    private function resolveActiveTenantMembership(User $user, int $tenantId): ?TenantMembership
    {
        $cacheableRequest = null;
        $cacheKey = ((int) $user->id).':'.$tenantId;

        if (app()->bound('request')) {
            $request = app('request');
            if ($request instanceof Request && $request->route() !== null && $request->isMethodSafe()) {
                $cacheableRequest = $request;
                $memo = $request->attributes->get('_dentra_tenant_membership');
                if (is_array($memo) && array_key_exists($cacheKey, $memo)) {
                    return $memo[$cacheKey] instanceof TenantMembership ? $memo[$cacheKey] : null;
                }
            }
        }

        $membership = $user->getActiveTenantMembership($tenantId);

        if ($cacheableRequest !== null) {
            $memo = $cacheableRequest->attributes->get('_dentra_tenant_membership');
            if (! is_array($memo)) {
                $memo = [];
            }
            $memo[$cacheKey] = $membership;
            $cacheableRequest->attributes->set('_dentra_tenant_membership', $memo);
        }

        return $membership;
    }
}
