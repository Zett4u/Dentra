<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Providers;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Models\Tenant;
use App\Models\TenantSubscription;

class DatabaseEntitlementResolver implements EntitlementResolver
{
    /**
     * Resolve effective access for a tenant based on authenticated database records.
     */
    public function resolveForTenant(int $tenantId): EffectiveAccess
    {
        $subscription = TenantSubscription::where('tenant_id', $tenantId)->first();

        if (! $subscription) {
            // Tenant has no subscription record. Look up tenant creation to enforce bounded trial.
            $tenant = Tenant::find($tenantId);
            $createdAt = $tenant?->created_at ?? now()->subDays(30);
            $trialExpiresAt = $createdAt->copy()->addDays(14);

            if (now()->gt($trialExpiresAt)) {
                // Fixed trial expired; fail closed to read-only EXPIRED mode. Prevents rolling free trials.
                return new TenantEffectiveAccess(
                    state: SubscriptionState::EXPIRED,
                    planCode: 'trial_expired',
                    entitlements: [
                        'standard_operations' => false,
                        'patient_management' => true,
                        'appointments' => false,
                        'billing' => false,
                        'data_export' => true,
                    ],
                    expiresAt: $trialExpiresAt
                );
            }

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
                expiresAt: $trialExpiresAt
            );
        }

        $now = now();
        $state = $subscription->status;

        // Dynamic time-based evaluation of effective subscription access
        if ($subscription->status === SubscriptionState::CANCELLED) {
            if ($subscription->expires_at && $subscription->expires_at->isFuture()) {
                // Scheduled cancellation: retains operational access until expiration timestamp
                $state = SubscriptionState::ACTIVE;
            } else {
                $state = SubscriptionState::CANCELLED;
            }
        } elseif ($subscription->status === SubscriptionState::SUSPENDED) {
            // Suspended state is strictly preserved: read-only clinical access, writes blocked
            $state = SubscriptionState::SUSPENDED;
        } elseif ($subscription->expires_at && $subscription->expires_at->isPast()) {
            if ($subscription->grace_period_ends_at && $subscription->grace_period_ends_at->isFuture()) {
                $state = SubscriptionState::GRACE_PERIOD;
            } else {
                $state = SubscriptionState::EXPIRED;
            }
        } elseif ($subscription->last_synced_at && $subscription->last_synced_at->diffInDays($now) > 14) {
            // Anti-privilege extension: stale offline snapshots (> 14 days without central sync) fail closed to EXPIRED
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
            gracePeriodEndsAt: $subscription->grace_period_ends_at,
            version: $subscription->subscription_version ? (int) $subscription->subscription_version : null
        );
    }

    public function resolveState(Tenant $tenant): EffectiveAccess
    {
        return $this->resolveForTenant((int) $tenant->id);
    }
}

