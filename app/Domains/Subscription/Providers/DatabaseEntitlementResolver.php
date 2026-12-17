<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Providers;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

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
            // Check signed Central offline lease / paired assertion before denying unsubscribed tenants
            $tenant = Tenant::find($tenantId);
            $orgUuid = trim((string) ($tenant?->xoftware_org_id ?? ''));
            if ($orgUuid !== '') {
                $lease = app(CentralEntitlementClient::class)->getCachedOfflineLease($orgUuid);
                if (is_array($lease) && ! empty($lease['authorized'])) {
                    $leaseState = match (strtolower(trim((string) ($lease['commercial_status'] ?? 'active')))) {
                        'active' => SubscriptionState::ACTIVE,
                        'trial' => SubscriptionState::TRIAL,
                        'past_due' => SubscriptionState::GRACE_PERIOD,
                        default => SubscriptionState::SUSPENDED,
                    };

                    return new TenantEffectiveAccess(
                        state: $leaseState,
                        planCode: (string) ($lease['plan_code'] ?? 'none'),
                        entitlements: is_array($lease['entitlements'] ?? null) ? $lease['entitlements'] : [],
                        expiresAt: ! empty($lease['valid_until']) ? Carbon::parse((string) $lease['valid_until']) : null,
                        version: isset($lease['subscription_version']) ? (int) $lease['subscription_version'] : null
                    );
                }
            }

            // Deny-by-default: never grant an unsubscribed/unprovisioned tenant a local 14-day free trial
            return new TenantEffectiveAccess(
                state: SubscriptionState::SUSPENDED,
                planCode: 'none',
                entitlements: [],
                expiresAt: null
            );
        }

        $now = now();
        $state = $subscription->status;
        $needsCentralSelfHeal = false;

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
        } elseif ($subscription->status === SubscriptionState::EXPIRED && $subscription->expires_at && $subscription->expires_at->isFuture()) {
            // Contradictory local state (marked expired while expiry date is still future); attempt live Central resync if paired
            $needsCentralSelfHeal = true;
            $state = SubscriptionState::EXPIRED;
        } elseif ($subscription->expires_at && $subscription->expires_at->isPast()) {
            if ($subscription->grace_period_ends_at && $subscription->grace_period_ends_at->isFuture()) {
                $state = SubscriptionState::GRACE_PERIOD;
            } else {
                $state = SubscriptionState::EXPIRED;
            }
        } elseif ($subscription->last_synced_at && $subscription->last_synced_at->diffInDays($now) > 14) {
            // Anti-privilege extension: stale offline snapshots (> 14 days without central sync) attempt live M2M resync when paired, else fail closed to EXPIRED
            $needsCentralSelfHeal = true;
            $state = SubscriptionState::EXPIRED;
        }

        if ($needsCentralSelfHeal) {
            $healed = $this->attemptCentralReconcileIfPaired($tenantId, $subscription);
            if ($healed !== null) {
                $subscription = $healed['subscription'];
                $state = $healed['state'];
            }
        }

        return new TenantEffectiveAccess(
            state: $state,
            planCode: $subscription->plan_code,
            entitlements: is_array($subscription->entitlements) ? $subscription->entitlements : [],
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

    /**
     * When a paired satellite detects an EXPIRED/stale snapshot whose expires_at is future or >14 days old,
     * query Central M2M entitlement assertion once per cooldown window before failing closed.
     *
     * @return ?array{subscription: TenantSubscription, state: SubscriptionState}
     */
    private function attemptCentralReconcileIfPaired(int $tenantId, TenantSubscription $subscription): ?array
    {
        try {
            $trust = SatellitePairingTrust::current();
            if (! $trust || ! $trust->isPaired() || empty($trust->deployment_uuid) || empty($trust->satellite_private_key_ciphertext) || empty($trust->central_issuer)) {
                return null;
            }

            $tenant = Tenant::find($tenantId);
            if (! $tenant || empty($tenant->xoftware_org_id)) {
                return null;
            }

            if (! Cache::add("central_entitlement_resync:{$tenantId}", 1, now()->addMinutes(5))) {
                return null;
            }

            $assertion = app(CentralEntitlementClient::class)->assertEntitlements((string) $tenant->xoftware_org_id, true);
            if (empty($assertion['authorized']) || empty($assertion['plan_code']) || $assertion['plan_code'] === 'none') {
                return null;
            }

            $commStatus = strtolower(trim((string) ($assertion['commercial_status'] ?? 'active')));
            $nextState = match ($commStatus) {
                'active' => SubscriptionState::ACTIVE,
                'trial' => SubscriptionState::TRIAL,
                'past_due' => SubscriptionState::GRACE_PERIOD,
                default => null,
            };
            if ($nextState === null) {
                return null;
            }

            $incomingVersion = isset($assertion['subscription_version']) && is_numeric($assertion['subscription_version'])
                ? (int) $assertion['subscription_version']
                : null;
            $currentVersion = (int) ($subscription->subscription_version ?? 0);
            if ($incomingVersion !== null && $incomingVersion < $currentVersion) {
                return null;
            }

            $validUntil = ! empty($assertion['valid_until']) ? Carbon::parse($assertion['valid_until']) : $subscription->expires_at;
            $entitlements = ! empty($assertion['entitlements']) && is_array($assertion['entitlements'])
                ? $assertion['entitlements']
                : $subscription->entitlements;

            $subscription->update([
                'status' => $nextState,
                'plan_code' => (string) $assertion['plan_code'],
                'subscription_version' => $incomingVersion ?? max(1, $currentVersion),
                'external_subscription_id' => $assertion['subscription_uuid'] ?: $subscription->external_subscription_id,
                'expires_at' => $validUntil,
                'entitlements' => $entitlements,
                'last_synced_at' => now(),
            ]);

            self::clearCache($tenantId);

            return [
                'subscription' => $subscription->fresh(),
                'state' => $nextState,
            ];
        } catch (\Throwable) {
            return null;
        }
    }
}
