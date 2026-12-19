<?php

declare(strict_types=1);

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Notification\Services\PushEndpointSecurityValidator;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Tenant\Services\PwaBrandingService;
use App\Models\BranchMembership;
use App\Models\Notification;
use App\Models\NotificationDelivery;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantProviderConfig;
use Closure;
use DomainException;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;
use Illuminate\Support\Facades\Log;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Psr\Http\Client\ClientInterface;
use Throwable;

class WebPushVapidDriver implements ChannelDriverInterface
{
    public function __construct(
        private readonly ?Closure $httpClientResolver = null,
        private readonly ?PushEndpointSecurityValidator $endpointValidator = null
    ) {}

    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        $enabled = array_key_exists('enabled', $credentials)
            ? (bool) $credentials['enabled']
            : (bool) config('notifications.web_push.enabled', false);

        if (! $enabled) {
            return ProviderResult::terminalFailure('web_push_disabled');
        }

        $vapidPublicKey = trim((string) ($credentials['vapid_public_key'] ?? config('notifications.web_push.vapid.public_key', '')));
        $vapidPrivateKey = trim((string) ($credentials['vapid_private_key'] ?? config('notifications.web_push.vapid.private_key', '')));
        $vapidSubject = $this->normalizeVapidSubject((string) ($credentials['vapid_subject'] ?? config('notifications.web_push.vapid.subject', 'mailto:support@xoftwarex.com')));

        if ($vapidPublicKey === '' || $vapidPrivateKey === '') {
            return ProviderResult::terminalFailure('web_push_vapid_keys_missing');
        }

        $subscription = $this->resolveSubscription($delivery);
        if (! $subscription || ! $subscription->isActive()) {
            return ProviderResult::terminalFailure('push_subscription_inactive');
        }

        $authFailure = $this->validateRecipientEligibility($delivery, $subscription);
        if ($authFailure !== null) {
            $subscription->markRevoked($authFailure);

            return ProviderResult::terminalFailure($authFailure);
        }

        $notification = $delivery->notification_id
            ? Notification::withoutGlobalScopes()
                ->where('tenant_id', (int) $delivery->tenant_id)
                ->find((int) $delivery->notification_id)
            : null;

        $tenantId = (int) $delivery->tenant_id;
        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        $tenantName = $tenant?->name;
        $clinicIcon = $tenant ? app(PwaBrandingService::class)->resolvePushNotificationIcon($tenant) : null;

        $category = (string) ($notification?->category ?: ($delivery->event_type ? explode('.', $delivery->event_type)[0] : 'general'));
        $eventType = $notification?->type ?: (is_string($delivery->event_type) && str_contains($delivery->event_type, '.') ? $delivery->event_type : null);
        $priority = (string) ($notification?->priority ?? 'normal');
        $referenceId = $notification?->reference_id ? (int) $notification->reference_id : ($delivery->resource_id ? (int) $delivery->resource_id : null);
        $notificationId = $notification ? (int) $notification->id : ($delivery->notification_id ? (int) $delivery->notification_id : null);

        $payload = app(NotificationOrchestratorService::class)->buildPrivacySafePushPayload(
            category: $category,
            referenceId: $referenceId,
            notificationId: $notificationId,
            eventType: $eventType,
            tenantName: is_string($tenantName) ? $tenantName : null,
            tenantId: $tenantId,
            priority: $priority,
            icon: $clinicIcon,
        );
        $payloadJson = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

        $publicKey = (string) $subscription->public_key;
        $authToken = (string) $subscription->auth_token;
        if ($publicKey === '' || $authToken === '') {
            $subscription->markRevoked('missing_subscription_keys');

            return ProviderResult::terminalFailure('push_subscription_keys_missing');
        }

        $maxFailures = max(1, (int) config('notifications.web_push.max_consecutive_failures', 5));
        $pushUrgency = in_array($priority, ['high', 'urgent'], true)
            ? 'high'
            : (string) config('notifications.web_push.urgency', 'normal');

        $validator = $this->endpointValidator ?? app(PushEndpointSecurityValidator::class);

        try {
            $target = $validator->resolveAndValidate((string) $subscription->endpoint);
        } catch (DomainException) {
            Log::warning('Web Push dispatch blocked by endpoint security policy.', [
                'tenant_id' => (int) $delivery->tenant_id,
                'push_subscription_id' => (int) $subscription->id,
            ]);
            $subscription->recordDeliveryFailure('push_endpoint_blocked', permanent: false, maxFailures: $maxFailures);

            return ProviderResult::terminalFailure('push_endpoint_blocked');
        }

        try {
            $client = $this->resolveHttpClient($validator, $target);
            $webPush = new WebPush(
                auth: [
                    'VAPID' => [
                        'subject' => $vapidSubject,
                        'publicKey' => $vapidPublicKey,
                        'privateKey' => $vapidPrivateKey,
                    ],
                ],
                defaultOptions: [
                    'TTL' => max(60, (int) config('notifications.web_push.ttl', 3600)),
                    'urgency' => $pushUrgency,
                    'topic' => $notificationId ? "dentra-notif-{$notificationId}" : null,
                ],
                client: $client
            );

            $webPushSubscription = Subscription::create([
                'endpoint' => (string) $subscription->endpoint,
                'publicKey' => $publicKey,
                'authToken' => $authToken,
                'contentEncoding' => (string) ($subscription->content_encoding ?: 'aes128gcm'),
            ]);

            $report = $webPush->sendOneNotification($webPushSubscription, $payloadJson);
        } catch (Throwable $e) {
            $sanitized = CredentialEncryptionService::sanitizeError($e->getMessage()) ?? 'web_push_dispatch_exception';
            $subscription->recordDeliveryFailure($sanitized, permanent: false, maxFailures: $maxFailures);

            if ($this->isConfigurationOrKeyException($e)) {
                return ProviderResult::terminalFailure("web_push_invalid_key_or_payload: {$sanitized}");
            }

            return ProviderResult::retryableFailure("web_push_transport_error: {$sanitized}");
        }

        $response = $report->getResponse();
        $statusCode = $response?->getStatusCode();

        if ($statusCode !== null && $statusCode >= 300 && $statusCode < 400) {
            $subscription->recordDeliveryFailure("http_{$statusCode}: redirect_blocked", permanent: false, maxFailures: $maxFailures);

            return ProviderResult::terminalFailure("push_provider_redirect_blocked_http_{$statusCode}");
        }

        if ($report->isSuccess()) {
            $subscription->markDeliverySuccess();
            $providerId = 'vapid_'.substr(hash('sha256', (string) ($delivery->idempotency_key ?: $delivery->id)), 0, 24);

            return ProviderResult::success($providerId);
        }

        $reason = CredentialEncryptionService::sanitizeError($report->getReason()) ?? 'web_push_delivery_failed';

        if ($report->isSubscriptionExpired() || in_array($statusCode, [404, 410], true)) {
            $subscription->markRevoked("http_{$statusCode}_expired");
            Log::info('Web Push subscription expired and revoked.', [
                'tenant_id' => (int) $delivery->tenant_id,
                'push_subscription_id' => (int) $subscription->id,
                'http_status' => $statusCode,
            ]);

            return ProviderResult::terminalFailure("push_subscription_expired_http_{$statusCode}");
        }

        if (in_array($statusCode, [400, 401, 403, 413], true)) {
            $subscription->recordDeliveryFailure("http_{$statusCode}: {$reason}", permanent: false, maxFailures: $maxFailures);

            return ProviderResult::terminalFailure("push_provider_rejected_http_{$statusCode}: {$reason}");
        }

        $subscription->recordDeliveryFailure("http_{$statusCode}: {$reason}", permanent: false, maxFailures: $maxFailures);

        return ProviderResult::retryableFailure(
            $statusCode ? "push_temporary_http_{$statusCode}: {$reason}" : "push_temporary_error: {$reason}"
        );
    }

    private function resolveSubscription(NotificationDelivery $delivery): ?PushSubscription
    {
        if ($delivery->push_subscription_id) {
            $sub = PushSubscription::query()
                ->where('tenant_id', (int) $delivery->tenant_id)
                ->find((int) $delivery->push_subscription_id);
            if ($sub) {
                return $sub;
            }
        }

        if ($delivery->recipient_reference) {
            return PushSubscription::query()
                ->where('tenant_id', (int) $delivery->tenant_id)
                ->where('endpoint', (string) $delivery->recipient_reference)
                ->orderByDesc('id')
                ->first();
        }

        return null;
    }

    private function validateRecipientEligibility(NotificationDelivery $delivery, PushSubscription $subscription): ?string
    {
        $tenantId = (int) $delivery->tenant_id;
        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        if (! $tenant || $tenant->status !== 'active') {
            return 'tenant_inactive';
        }

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        if (! $effectiveAccess->isOperational()) {
            return 'tenant_not_operational';
        }

        $user = $subscription->user()->withTrashed()->first();
        if (! $user || $user->deleted_at !== null || ($user->status ?? '') !== 'active' || $user->isPlatformOperator()) {
            return 'recipient_inactive';
        }

        $membership = TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', (int) $user->id)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->first();

        if (! $membership) {
            return 'tenant_membership_revoked';
        }

        $branchId = $delivery->branch_id ? (int) $delivery->branch_id : null;
        if ($branchId !== null && $branchId > 0 && ! in_array((string) $membership->role, ['org_owner', 'admin'], true)) {
            $hasBranchAccess = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', (int) $user->id)
                ->where('status', 'active')
                ->exists();

            if (! $hasBranchAccess) {
                return 'branch_access_revoked';
            }
        }

        return null;
    }

    /**
     * @param  array{endpoint: string, scheme: string, host: string, port: int, is_ip_literal: bool, resolved_ips: list<string>}  $target
     */
    private function resolveHttpClient(PushEndpointSecurityValidator $validator, array $target): ?ClientInterface
    {
        if ($this->httpClientResolver !== null) {
            $resolved = ($this->httpClientResolver)($target);
            if ($resolved instanceof ClientInterface) {
                return $resolved;
            }
        }

        if (app()->bound(ClientInterface::class)) {
            return app(ClientInterface::class);
        }

        return new Client($validator->buildPinnedGuzzleOptions($target));
    }

    private function normalizeVapidSubject(string $rawSubject): string
    {
        $trimmed = trim($rawSubject);
        if (str_starts_with($trimmed, 'mailto:') || str_starts_with($trimmed, 'https://')) {
            return $trimmed;
        }

        return 'mailto:support@xoftwarex.com';
    }

    private function isConfigurationOrKeyException(Throwable $e): bool
    {
        if ($e instanceof GuzzleException) {
            return false;
        }

        $msg = strtolower($e->getMessage());

        return str_contains($msg, 'vapid')
            || str_contains($msg, 'key')
            || str_contains($msg, 'content encoding')
            || $e instanceof \ValueError
            || $e instanceof \InvalidArgumentException;
    }
}
