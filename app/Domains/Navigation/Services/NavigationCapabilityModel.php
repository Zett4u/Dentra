<?php

namespace App\Domains\Navigation\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\User;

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
        ?BranchContext $branchContext = null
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

        // 2. Resolve capability map
        $can = fn (string $cap) => $this->capabilityResolver->can($user, $cap, $tenantContext, $branchContext);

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
        ];
    }
}
