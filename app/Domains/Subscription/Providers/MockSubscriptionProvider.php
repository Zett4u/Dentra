<?php

namespace App\Domains\Subscription\Providers;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Models\Tenant;
use App\Models\TenantSubscription;

class MockSubscriptionProvider implements EntitlementResolver
{
    /**
     * @var array<int, EffectiveAccess>
     */
    private static array $mockOverrides = [];

    public function resolveForTenant(int $tenantId): EffectiveAccess
    {
        if (isset(self::$mockOverrides[$tenantId])) {
            return self::$mockOverrides[$tenantId];
        }

        $subscription = TenantSubscription::where('tenant_id', $tenantId)->first();

        if (! $subscription) {
            // Default new/unassigned clinic to trial
            return new TenantEffectiveAccess(
                state: SubscriptionState::TRIAL,
                planCode: 'trial',
                entitlements: [
                    'standard_operations' => true,
                    'patient_management' => true,
                    'appointments' => true,
                    'billing' => true,
                    'data_export' => true,
                ],
                expiresAt: now()->addDays(14)
            );
        }

        $now = now();
        $state = $subscription->status;

        // Dynamic time-based evaluation of effective subscription access
        if ($subscription->status === SubscriptionState::CANCELLED) {
            if ($subscription->expires_at && $subscription->expires_at->isFuture()) {
                // Scheduled cancellation: retains full operational access until effective expiration timestamp
                $state = SubscriptionState::ACTIVE;
            } else {
                $state = SubscriptionState::CANCELLED;
            }
        } elseif ($subscription->expires_at && $subscription->expires_at->isPast()) {
            if ($subscription->grace_period_ends_at && $subscription->grace_period_ends_at->isFuture()) {
                $state = SubscriptionState::GRACE_PERIOD;
            } else {
                $state = SubscriptionState::EXPIRED;
            }
        } elseif ($subscription->last_synced_at && $subscription->last_synced_at->diffInDays($now) > 14) {
            // Anti-privilege extension: stale offline snapshots (> 14 days without sync) transition to EXPIRED
            $state = SubscriptionState::EXPIRED;
        }

        return new TenantEffectiveAccess(
            state: $state,
            planCode: $subscription->plan_code,
            entitlements: $subscription->entitlements ?? [
                'standard_operations' => true,
                'patient_management' => true,
                'appointments' => true,
                'billing' => true,
                'data_export' => true,
            ],
            expiresAt: $subscription->expires_at,
            gracePeriodEndsAt: $subscription->grace_period_ends_at
        );
    }

    public function resolveState(Tenant $tenant): EffectiveAccess
    {
        return $this->resolveForTenant((int) $tenant->id);
    }

    public static function setMockOverride(int $tenantId, EffectiveAccess $access): void
    {
        self::$mockOverrides[$tenantId] = $access;
    }

    public static function clearOverrides(): void
    {
        self::$mockOverrides = [];
    }
}
