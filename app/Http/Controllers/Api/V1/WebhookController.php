<?php

namespace App\Http\Controllers\Api\V1;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use App\Services\Webhook\WebhookSecurityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

class WebhookController extends Controller
{
    public function __construct(
        private readonly WebhookSecurityService $securityService
    ) {}

    /**
     * Handle incoming Xoftware X webhook with durable MySQL idempotency.
     */
    public function handle(Request $request): JsonResponse
    {
        $webhookId = (string) ($request->header('X-Webhook-ID') ?? $request->header('X-Xoftware-Delivery') ?? $request->json('id') ?? '');
        if (empty($webhookId)) {
            $webhookId = (string) Str::uuid();
        }

        $rawPayload = $request->getContent();
        $payload = json_decode($rawPayload, true) ?? [];

        // Support both CloudEvents v1.0 and standard payload formats
        $eventData = (isset($payload['data']) && is_array($payload['data'])) ? $payload['data'] : $payload;
        $eventType = (string) ($payload['event_type'] ?? $payload['type'] ?? $request->header('X-Xoftware-Event') ?? 'unknown');

        // Resolve tenant: match by central organization UUID first, then local tenant ID
        $orgUuid = $eventData['organization_uuid'] ?? $eventData['org_uuid'] ?? $payload['organization_uuid'] ?? null;
        $tenantId = null;

        if (! empty($orgUuid)) {
            $tenant = Tenant::where('xoftware_org_id', $orgUuid)->first();
            if ($tenant) {
                $tenantId = $tenant->id;
            }
        }

        if (! $tenantId) {
            $tenantId = isset($eventData['tenant_id']) ? (int) $eventData['tenant_id'] : (isset($payload['tenant_id']) ? (int) $payload['tenant_id'] : null);
        }

        // Read-only lookup fallback via already-bound subscription_uuid (never provisions tenants)
        if (! $tenantId) {
            $boundSubUuid = $eventData['subscription_uuid'] ?? $payload['subscription_uuid'] ?? null;
            if (is_string($boundSubUuid) && $boundSubUuid !== '') {
                $matchedTenantId = TenantSubscription::where('external_subscription_id', $boundSubUuid)->value('tenant_id');
                if ($matchedTenantId) {
                    $tenantId = (int) $matchedTenantId;
                }
            }
        }

        // Automatic Idempotent Tenant Creation for new entitled organization subscriptions
        if (! $tenantId && ! empty($orgUuid) && (str_starts_with($eventType, 'subscription.') || in_array($eventType, ['tenant.provisioned', 'clinic.provision'], true))) {
            $orgName = (string) ($eventData['organization']['name'] ?? $eventData['organization_name'] ?? $payload['organization_name'] ?? 'Clinic ' . substr((string) $orgUuid, 0, 8));
            $baseSlug = Str::slug($orgName);
            if (empty($baseSlug)) {
                $baseSlug = 'clinic-' . substr((string) $orgUuid, 0, 8);
            }
            $slug = $baseSlug;
            $counter = 1;
            while (Tenant::where('slug', $slug)->exists()) {
                $slug = "{$baseSlug}-{$counter}";
                $counter++;
            }

            $tenant = Tenant::create([
                'name' => $orgName,
                'slug' => $slug,
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
                'default_clinical_chart' => 'split',
                'operations_mode' => 'team_based',
                'xoftware_org_id' => $orgUuid,
            ]);
            $tenantId = $tenant->id;
            Log::info("WebhookController: Auto-provisioned DENTRA tenant #{$tenantId} for central org {$orgUuid}");
        }

        // 1. Fast path: Redis replay optimization
        if (! $this->securityService->checkRedisReplayFilter($webhookId)) {
            return response()->json([
                'status' => 'acknowledged',
                'message' => 'Duplicate webhook detected via replay filter (idempotent response).',
                'webhook_id' => $webhookId,
            ], 200);
        }

        // Unresolved tenant check for subscription events (fails closed with 422)
        if (! $tenantId && (str_starts_with($eventType, 'subscription.') || str_starts_with($eventType, 'com.xoftware.subscription.') || $eventType === 'entitlement.updated')) {
            return response()->json([
                'error' => 'UNRESOLVED_TENANT_BINDING',
                'message' => 'Target tenant could not be resolved from webhook payload.',
                'webhook_id' => $webhookId,
            ], 422);
        }

        // 2. Authoritative path: Durable MySQL Idempotency Claim
        $claim = $this->securityService->claimDurableWebhook(
            webhookId: $webhookId,
            source: 'xoftware_x',
            eventType: $eventType,
            tenantId: $tenantId,
            rawPayload: $rawPayload
        );

        if ($claim['status'] === 'duplicate') {
            return response()->json([
                'status' => 'acknowledged',
                'message' => 'Webhook already recorded or processed (durable idempotent response).',
                'webhook_id' => $webhookId,
            ], 200);
        }

        if ($claim['status'] === 'in_flight') {
            return response()->json([
                'error' => 'WEBHOOK_IN_FLIGHT',
                'message' => 'Webhook is currently being processed by another worker.',
                'webhook_id' => $webhookId,
            ], 409);
        }

        $event = $claim['event'];

        // 3. Process business mutations in transactional boundary
        try {
            $result = DB::transaction(function () use ($eventType, $payload, $eventData, $tenantId, $request) {
                return $this->processBusinessEvent($eventType, $payload, $eventData, $tenantId, $request);
            });

            // Mark completed in MySQL idempotency log
            $event?->markProcessed();

            // Mark in Redis replay filter so future fast-path checks immediately hit cache
            $this->securityService->markRedisProcessed($webhookId);

            return response()->json([
                'status' => $result['status'] ?? 'processed',
                'message' => $result['message'] ?? 'Webhook successfully processed.',
                'webhook_id' => $webhookId,
                'event_type' => $eventType,
                'persisted_version' => $result['persisted_version'] ?? null,
                'tenant_id' => $tenantId,
            ], 200);
        } catch (Throwable $e) {
            $event?->markFailed($e->getMessage());
            Log::error("Webhook {$webhookId} processing failed: {$e->getMessage()}");

            return response()->json([
                'error' => 'WEBHOOK_PROCESSING_FAILED',
                'message' => 'Internal error occurred during webhook execution.',
            ], 500);
        }
    }

    /**
     * Execute domain state changes according to event type with strict ordering and validation.
     *
     * @return array{status: string, message: string, persisted_version?: ?int, tenant_id?: ?int}
     */
    private function processBusinessEvent(string $eventType, array $payload, array $eventData, ?int $tenantId, Request $request): array
    {
        switch (true) {
            case str_starts_with($eventType, 'subscription.') || str_starts_with($eventType, 'com.xoftware.subscription.') || $eventType === 'entitlement.updated':
                $isEntitlementEvent = ($eventType === 'entitlement.updated');
                $rawStatus = $eventData['status'] ?? $payload['status'] ?? null;
                $action = $eventData['action'] ?? $payload['action'] ?? null;

                if (! $rawStatus && ! empty($action)) {
                    $rawStatus = match ($action) {
                        'suspend' => 'suspended',
                        'resume' => 'active',
                        'revoke' => 'canceled',
                        default => null,
                    };
                }
                if (! $rawStatus) {
                    if (str_ends_with($eventType, '.suspended')) {
                        $rawStatus = 'suspended';
                    } elseif (str_ends_with($eventType, '.resumed')) {
                        $rawStatus = 'active';
                    } elseif (str_ends_with($eventType, '.expired')) {
                        $rawStatus = 'expired';
                    } elseif (str_ends_with($eventType, '.canceled') || str_ends_with($eventType, '.cancelled')) {
                        $rawStatus = 'canceled';
                    }
                }

                $hasExplicitGranted = array_key_exists('granted', $eventData) || array_key_exists('granted', $payload);
                $grantedFlag = $hasExplicitGranted ? (bool) ($eventData['granted'] ?? $payload['granted']) : null;

                if (! $tenantId || (! $isEntitlementEvent && ! $rawStatus)) {
                    Log::warning("Ignored webhook {$eventType}: missing tenant ID or status.", ['tenant_id' => $tenantId, 'status' => $rawStatus]);

                    return [
                        'status' => 'acknowledged',
                        'message' => 'Missing tenant ID or unresolvable status.',
                        'tenant_id' => $tenantId,
                    ];
                }

                // Verify and lock tenant atomically under transaction to prevent concurrent creation races
                $tenant = Tenant::where('id', $tenantId)->lockForUpdate()->first();
                if (! $tenant) {
                    Log::warning("Ignored webhook subscription update for non-existent tenant {$tenantId}");

                    return [
                        'status' => 'acknowledged',
                        'message' => 'Tenant does not exist.',
                        'tenant_id' => $tenantId,
                    ];
                }

                // Pessimistic exclusive row lock on existing subscription before evaluating status fallback
                $existingSub = TenantSubscription::where('tenant_id', $tenantId)->lockForUpdate()->first();

                // Stop raw webhook subscription-status writes: map upstream lifecycle states safely
                $state = null;
                if ($rawStatus !== null && $rawStatus !== '') {
                    $rawStatusStr = (string) $rawStatus;
                    $state = SubscriptionState::tryFrom($rawStatusStr);
                    if (! $state) {
                        $state = match (strtolower($rawStatusStr)) {
                            'trial', 'trialing' => SubscriptionState::TRIAL,
                            'active', 'renewed', 'resumed' => SubscriptionState::ACTIVE,
                            'past_due', 'grace_period' => SubscriptionState::GRACE_PERIOD,
                            'suspended', 'delinquent' => SubscriptionState::SUSPENDED,
                            'expired' => SubscriptionState::EXPIRED,
                            'canceled', 'cancelled', 'terminated', 'revoked' => SubscriptionState::CANCELLED,
                            default => null,
                        };
                    }

                    if (! $state) {
                        Log::warning("Ignored webhook {$eventType} with untrusted/unmapped status: '{$rawStatusStr}' for tenant {$tenantId}");

                        return [
                            'status' => 'acknowledged',
                            'message' => "Untrusted/unmapped status '{$rawStatusStr}'.",
                            'persisted_version' => (int) ($existingSub?->subscription_version ?? 0),
                            'tenant_id' => $tenantId,
                        ];
                    }
                } elseif ($isEntitlementEvent) {
                    if ($grantedFlag === false) {
                        $state = ($existingSub && in_array($existingSub->status, [SubscriptionState::SUSPENDED, SubscriptionState::CANCELLED], true))
                            ? $existingSub->status
                            : SubscriptionState::EXPIRED;
                    } elseif ($existingSub) {
                        $state = $existingSub->status;
                    } else {
                        Log::warning("Ignored unstatused entitlement.updated for tenant {$tenantId} without an existing subscription.");

                        return [
                            'status' => 'acknowledged',
                            'message' => 'Unstatused entitlement update on non-existent subscription.',
                            'tenant_id' => $tenantId,
                        ];
                    }
                }

                // If granted=false explicitly revokes access while status wasn't restricted, fail closed to EXPIRED
                if ($isEntitlementEvent && $grantedFlag === false && $state->allowsOperationalWrites()) {
                    $state = SubscriptionState::EXPIRED;
                }

                // Extract authoritative monotonic subscription version and external ID
                $incomingVersionRaw = $eventData['version'] ?? $payload['version'] ?? $eventData['subscription_version'] ?? $payload['subscription_version'] ?? null;
                $incomingVersion = ($incomingVersionRaw !== null && is_numeric($incomingVersionRaw)) ? (int) $incomingVersionRaw : null;

                $incomingExtSubIdRaw = $eventData['subscription_uuid'] ?? $eventData['subscription_id'] ?? $payload['subscription_uuid'] ?? $payload['subscription_id'] ?? null;
                $incomingExtSubId = $incomingExtSubIdRaw !== null ? (string) $incomingExtSubIdRaw : null;

                // Anti-Reactivation Guard & Event Ordering:
                $eventTimestamp = $eventData['time'] ?? $payload['time'] ?? $payload['created_at'] ?? $request->header('X-Webhook-Timestamp');
                $eventTime = null;
                if ($eventTimestamp) {
                    try {
                        $eventTime = is_numeric($eventTimestamp)
                            ? Carbon::createFromTimestamp((int) $eventTimestamp)
                            : Carbon::parse($eventTimestamp);
                    } catch (Throwable $e) {
                        Log::warning("Could not parse webhook event timestamp: {$e->getMessage()}");
                    }
                }

                if ($existingSub) {
                    $isRestricted = in_array($existingSub->status, [SubscriptionState::EXPIRED, SubscriptionState::SUSPENDED, SubscriptionState::CANCELLED], true);
                    $attemptingReactivation = in_array($state, [SubscriptionState::ACTIVE, SubscriptionState::TRIAL, SubscriptionState::GRACE_PERIOD], true);

                    // 1. Subscription Identity & Anti-Bypass Guard
                    // Once bound, events cannot omit subscription ID or carry a stale/mismatched ID from a retired subscription
                    $hasEstablishedId = $existingSub->external_subscription_id !== null && $existingSub->external_subscription_id !== '';

                    if ($hasEstablishedId) {
                        if ($incomingExtSubId === null || $incomingExtSubId === '') {
                            Log::warning("Blocked subscription webhook event lacking subscription ID for already-bound tenant {$tenantId}. Authoritative ID: '{$existingSub->external_subscription_id}'");

                            return [
                                'status' => 'acknowledged',
                                'message' => 'Blocked subscription webhook event lacking subscription ID.',
                                'persisted_version' => (int) ($existingSub->subscription_version ?? 0),
                                'tenant_id' => $tenantId,
                            ];
                        }

                        if ($incomingExtSubId !== $existingSub->external_subscription_id) {
                            $isLegitimateReplacement = ($eventType === 'subscription.created' || ! empty($eventData['is_replacement']) || ! empty($payload['is_replacement']));

                            if (! $isLegitimateReplacement) {
                                Log::warning("Blocked subscription event with mismatched/retired subscription ID '{$incomingExtSubId}' for tenant {$tenantId}. Authoritative ID is '{$existingSub->external_subscription_id}'");

                                return [
                                    'status' => 'acknowledged',
                                    'message' => 'Blocked subscription event with mismatched subscription ID.',
                                    'persisted_version' => (int) ($existingSub->subscription_version ?? 0),
                                    'tenant_id' => $tenantId,
                                ];
                            }

                            // Legitimate replacement: reset version sequence for the new subscription identity
                            $finalExtSubId = $incomingExtSubId;
                            $finalVersion = $incomingVersion ?? 1;
                        }
                    }

                    // 2. Authoritative Monotonic Subscription Version Ordering (for same subscription)
                    $isSameSubscription = (! $hasEstablishedId || $incomingExtSubId === $existingSub->external_subscription_id);

                    if ($isSameSubscription) {
                        if ($incomingVersion !== null) {
                            if ($existingSub->subscription_version !== null && (int) $existingSub->subscription_version > 0) {
                                if ($incomingVersion <= (int) $existingSub->subscription_version) {
                                    Log::warning("Ignored duplicate or lower subscription version for tenant {$tenantId}. Incoming version: {$incomingVersion}, Current version: {$existingSub->subscription_version}");

                                    return [
                                        'status' => 'acknowledged',
                                        'message' => "Stale or duplicate subscription version {$incomingVersion} ignored. Current version is {$existingSub->subscription_version}.",
                                        'persisted_version' => (int) $existingSub->subscription_version,
                                        'tenant_id' => $tenantId,
                                    ];
                                }
                            }
                        } else {
                            // Fall back to strict timestamp ordering for unversioned updates and entitlement syncs
                            if ($eventTime && $existingSub->last_synced_at) {
                                if ($eventTime->lte($existingSub->last_synced_at)) {
                                    Log::warning("Ignored out-of-order webhook event for tenant {$tenantId}. Event time: {$eventTime->toISOString()}, Last synced: {$existingSub->last_synced_at->toISOString()}");

                                    return [
                                        'status' => 'processed',
                                        'message' => 'Stale out-of-order event ignored.',
                                        'persisted_version' => (int) ($existingSub->subscription_version ?? 0),
                                        'tenant_id' => $tenantId,
                                    ];
                                }
                            } elseif ($isEntitlementEvent && $existingSub->last_synced_at && ! $eventTime) {
                                Log::warning("Ignored timestamp-less unversioned entitlement.updated event for tenant {$tenantId}");

                                return [
                                    'status' => 'acknowledged',
                                    'message' => 'Timestamp-less unversioned entitlement update ignored.',
                                    'persisted_version' => (int) ($existingSub->subscription_version ?? 0),
                                    'tenant_id' => $tenantId,
                                ];
                            } elseif ($isRestricted && $attemptingReactivation) {
                                Log::warning("Blocked reactivation attempt lacking event timestamp for tenant {$tenantId}");

                                return [
                                    'status' => 'acknowledged',
                                    'message' => 'Blocked reactivation attempt lacking event timestamp.',
                                    'persisted_version' => (int) ($existingSub->subscription_version ?? 0),
                                    'tenant_id' => $tenantId,
                                ];
                            }
                        }
                    }

                    // Anti-reactivation sanity check: even with versions, an expired/cancelled/suspended subscription cannot be reactivated by a stale retrograde event
                    if ($isRestricted && $attemptingReactivation) {
                        if ($eventTime && $existingSub->last_synced_at && $eventTime->lt($existingSub->last_synced_at)) {
                            Log::warning("Blocked reactivation attempt with retrograde timestamp for tenant {$tenantId}");

                            return [
                                'status' => 'acknowledged',
                                'message' => 'Blocked reactivation attempt with retrograde timestamp.',
                                'persisted_version' => (int) ($existingSub->subscription_version ?? 0),
                                'tenant_id' => $tenantId,
                            ];
                        }
                    }
                }

                $planCode = $eventData['plan_code'] ?? $payload['plan_code'] ?? ($existingSub?->plan_code ?? 'pro');
                $expiresAt = $eventData['effective_until'] ?? $eventData['valid_until'] ?? $eventData['expires_at'] ?? $payload['effective_until'] ?? $payload['valid_until'] ?? $payload['expires_at'] ?? $existingSub?->expires_at;
                $graceEndsAt = $eventData['grace_period_ends_at'] ?? $payload['grace_period_ends_at'] ?? $existingSub?->grace_period_ends_at;
                $incomingCapabilities = $eventData['capabilities'] ?? $eventData['entitlements'] ?? $payload['capabilities'] ?? $payload['entitlements'] ?? null;
                $entitlements = is_array($incomingCapabilities) ? $incomingCapabilities : $existingSub?->entitlements;
                $incomingQuotas = $eventData['quotas'] ?? $payload['quotas'] ?? null;
                if (is_array($incomingQuotas)) {
                    $entitlements = is_array($entitlements) ? $entitlements : [];
                    $quotaToNestedMap = [
                        'max_users' => 'users',
                        'max_doctors' => 'doctors',
                        'max_branches' => 'branches',
                    ];
                    foreach ($quotaToNestedMap as $quotaKey => $nestedKey) {
                        if (isset($incomingQuotas[$quotaKey]) && is_numeric($incomingQuotas[$quotaKey])) {
                            $limitValue = (int) $incomingQuotas[$quotaKey];
                            $entitlements[$quotaKey] = $limitValue;
                            $existingNested = is_array($entitlements[$nestedKey] ?? null) ? $entitlements[$nestedKey] : [];
                            $entitlements[$nestedKey] = array_merge($existingNested, ['limit' => $limitValue]);
                        }
                    }
                }

                $hasExplicitPlanCode = array_key_exists('plan_code', $eventData) || array_key_exists('plan_code', $payload);
                if ($isEntitlementEvent && ! $hasExplicitPlanCode && $planCode === 'clinic-starter' && is_array($entitlements)) {
                    $hasProCapability = in_array('emr', $entitlements, true)
                        || in_array('clinic_billing', $entitlements, true)
                        || ! empty($entitlements['emr'])
                        || ! empty($entitlements['clinic_billing']);
                    if ($hasProCapability) {
                        $planCode = 'clinic-pro';
                    }
                }
                $syncedAt = $eventTime ?? now();
                $finalVersion = $finalVersion ?? ($incomingVersion ?? ($existingSub?->subscription_version ?? 0));
                $finalExtSubId = $finalExtSubId ?? ($incomingExtSubId ?? ($existingSub?->external_subscription_id));

                if ($existingSub) {
                    $existingSub->update([
                        'status' => $state,
                        'plan_code' => $planCode,
                        'subscription_version' => $finalVersion,
                        'external_subscription_id' => $finalExtSubId,
                        'expires_at' => $expiresAt ? Carbon::parse($expiresAt) : null,
                        'grace_period_ends_at' => $graceEndsAt ? Carbon::parse($graceEndsAt) : null,
                        'entitlements' => $entitlements,
                        'last_synced_at' => $syncedAt,
                    ]);
                } else {
                    $existingSub = TenantSubscription::create([
                        'tenant_id' => $tenantId,
                        'status' => $state,
                        'plan_code' => $planCode,
                        'subscription_version' => $finalVersion,
                        'external_subscription_id' => $finalExtSubId,
                        'effective_from' => now(),
                        'expires_at' => $expiresAt ? Carbon::parse($expiresAt) : null,
                        'grace_period_ends_at' => $graceEndsAt ? Carbon::parse($graceEndsAt) : null,
                        'entitlements' => $entitlements,
                        'last_synced_at' => $syncedAt,
                    ]);
                }

                // Transactional Outbox Integration: Record SSE event inside DB transaction
                $outboxRelay = app(\App\Domains\Realtime\Services\OutboxRelayService::class);
                $sseEvent = $outboxRelay->record(
                    tenantId: (int) $tenantId,
                    eventType: 'subscription.updated',
                    payload: [
                        'subscription_state' => $state->value,
                        'plan_code' => $planCode,
                        'version' => $finalVersion,
                        'expires_at' => $expiresAt ? Carbon::parse($expiresAt)->toIso8601String() : null,
                        'grace_period_ends_at' => $graceEndsAt ? Carbon::parse($graceEndsAt)->toIso8601String() : null,
                        'quotas' => $eventData['quotas'] ?? $payload['quotas'] ?? null,
                        'allows_write' => $state->allowsOperationalWrites(),
                        'is_read_only' => $state->isReadOnlyMode(),
                        'updated_at' => now()->toIso8601String(),
                    ],
                    branchId: null,
                    userId: null
                );

                // Publish to Redis Stream after transaction commits
                DB::afterCommit(function () use ($tenantId, $sseEvent) {
                    try {
                        app(\App\Domains\Realtime\Contracts\RedisStreamServiceInterface::class)->publish((int) $tenantId, $sseEvent);
                        $sseEvent->update(['published_at' => now()]);
                    } catch (Throwable $e) {
                        Log::warning("Could not immediately publish sseEvent to Redis for tenant {$tenantId}: {$e->getMessage()}");
                    }
                });

                return [
                    'status' => 'processed',
                    'message' => 'Subscription successfully synchronized.',
                    'persisted_version' => $finalVersion,
                    'tenant_id' => $tenantId,
                ];

            case $eventType === 'tenant.status_changed':
                if ($tenantId && isset($eventData['status'])) {
                    $validStatuses = ['active', 'suspended', 'closed'];
                    if (in_array($eventData['status'], $validStatuses, true)) {
                        Tenant::where('id', $tenantId)->update(['status' => $eventData['status']]);
                    } else {
                        Log::warning("Invalid tenant status '{$eventData['status']}' received for tenant {$tenantId}");
                    }
                }

                return [
                    'status' => 'processed',
                    'message' => 'Tenant status updated.',
                    'tenant_id' => $tenantId,
                ];

            case $eventType === 'tenant.provisioned':
                $orgUuidLog = $orgUuid ?? 'unknown';
                Log::info("Tenant provisioned webhook processed for tenant_id: [{$tenantId}], org_uuid: [{$orgUuidLog}].");

                return [
                    'status' => 'processed',
                    'message' => 'Tenant provisioned confirmed.',
                    'tenant_id' => $tenantId,
                ];

            default:
                Log::info("Unhandled webhook event type: {$eventType}");

                return [
                    'status' => 'processed',
                    'message' => 'Event unhandled but acknowledged.',
                    'tenant_id' => $tenantId,
                ];
        }
    }
}
