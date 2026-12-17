<?php

declare(strict_types=1);

namespace Tests\Concerns;

use App\Context\TenantContext;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\DatabaseEntitlementResolver;
use App\Models\Tenant;
use App\Models\TenantSubscription;

trait SeedsOperationalClinicSubscription
{
    protected function setUpSeedsOperationalClinicSubscription(): void
    {
        Tenant::created(function (Tenant $tenant): void {
            if (! TenantSubscription::where('tenant_id', $tenant->id)->exists()) {
                $previousContext = TenantContext::current();
                if ($previousContext && $previousContext->getTenantId() !== (int) $tenant->id) {
                    TenantContext::clear();
                }

                try {
                    TenantSubscription::create([
                        'tenant_id' => $tenant->id,
                        'status' => SubscriptionState::ACTIVE,
                        'plan_code' => 'clinic-pro',
                        'subscription_version' => 1,
                        'effective_from' => now()->subDay(),
                        'expires_at' => now()->addYear(),
                        'entitlements' => [
                            'appointments',
                            'patients',
                            'patient_management',
                            'emr',
                            'clinic_billing',
                            'billing',
                            'queue',
                            'follow_up',
                            'reports',
                            'data_export',
                            'standard_operations',
                        ],
                        'last_synced_at' => now(),
                    ]);
                } finally {
                    if ($previousContext && $previousContext->getTenantId() !== (int) $tenant->id) {
                        TenantContext::set($previousContext);
                    }
                }

                DatabaseEntitlementResolver::forgetTenant((int) $tenant->id);
            }
        });
    }
}
