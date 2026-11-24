<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Providers;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use Illuminate\Http\Request;

class DatabaseEntitlementResolver implements EntitlementResolver
{
    private const REQUEST_CACHE_ATTR = '_dentra_entitlement_memo';

    /**
     * Clear any request-scoped entitlement memoization (all tenants or a single tenant).
     */
    public static function clearCache(?int $tenantId = null): void
    {
        if (! app()->bound('request')) {
            return;
        }

        $request = app('request');
        if (! $request instanceof Request) {
            return;
        }

        if ($tenantId === null) {
            $request->attributes->remove(self::REQUEST_CACHE_ATTR);

            return;
        }

        $memo = $request->attributes->get(self::REQUEST_CACHE_ATTR);
        if (is_array($memo) && array_key_exists($tenantId, $memo)) {
            unset($memo[$tenantId]);
            $request->attributes->set(self::REQUEST_CACHE_ATTR, $memo);
        }
    }

    /**
     * Alias for forgetting one tenant's request-scoped entitlement memo.
     */
    public static function forgetTenant(int $tenantId): void
    {
        self::clearCache($tenantId);
    }

    /**
     * Resolve effective access for a tenant based on authenticated database records.
     *
     * Safely memoizes within a single routed read-only HTTP request (GET/HEAD) via
     * Request attributes so repeated resolver lookups across middleware, controllers,
     * and Inertia shared props execute at most one query per tenant without leaking
     * across requests, Octane workers, write requests, or test mutations.
     */
    public function resolveForTenant(int $tenantId): EffectiveAccess
    {
        $cacheableRequest = $this->getCacheableRequest();
        if ($cacheableRequest !== null) {
            $memo = $cacheableRequest->attributes->get(self::REQUEST_CACHE_ATTR);
            if (is_array($memo) && isset($memo[$tenantId]) && $memo[$tenantId] instanceof EffectiveAccess) {
                return $memo[$tenantId];
            }
        }

        $resolved = $this->resolveFromDatabase($tenantId);

        if ($cacheableRequest !== null) {
            $memo = $cacheableRequest->attributes->get(self::REQUEST_CACHE_ATTR);
            if (! is_array($memo)) {
                $memo = [];
            }
            $memo[$tenantId] = $resolved;
            $cacheableRequest->attributes->set(self::REQUEST_CACHE_ATTR, $memo);
        }

        return $resolved;
    }

    /**
     * Resolve authoritative entitlement state directly from persisted database records.
     */
    private function resolveFromDatabase(int $tenantId): EffectiveAccess
    {
        $subscription = TenantSubscription::where('tenant_id', $tenantId)
            ->orderByDesc('id')
            ->first();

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

    private function getCacheableRequest(): ?Request
    {
        if (! app()->bound('request')) {
            return null;
        }

        $request = app('request');
        if (! $request instanceof Request) {
            return null;
        }

        // Only memoize routed read-only HTTP requests (GET/HEAD) so state-changing
        // requests and direct service/unit test calls never observe stale subscription data.
        if ($request->route() === null || ! $request->isMethodSafe()) {
            return null;
        }

        return $request;
    }

    public function resolveState(Tenant $tenant): EffectiveAccess
    {
        return $this->resolveForTenant((int) $tenant->id);
    }
}

