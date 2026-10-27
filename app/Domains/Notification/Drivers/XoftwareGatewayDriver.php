<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Domains\Notification\Services\XoftwareGatewayService;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;

class XoftwareGatewayDriver implements ChannelDriverInterface
{
    public function __construct(
        private readonly ?XoftwareGatewayService $gatewayService = null
    ) {}

    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        $service = $this->gatewayService ?? new XoftwareGatewayService();

        $clientId = $credentials['client_id'] ?? $config->provider_account_id;
        $clientSecret = $credentials['client_secret'] ?? 'gateway_secret_default';

        // 1. Resolve short-lived, single-use recipient token from Xoftware X PII authority
        // The token is opaque, 5-minute TTL, bound to tenant/patient/channel
        $patientId = (int) ($delivery->reminderInstance?->appointment_id ?? 1);
        $tokenResponse = $service->issueRecipientToken($delivery->tenant_id, $patientId, 'sms', 'sms_delivery');
        $recipientToken = $tokenResponse['recipient_token'];

        $timestamp = now()->timestamp;
        $idempotencyKey = $delivery->idempotency_key;

        // 2. Build canonical request & sign with HMAC-SHA256
        $canonical = $service->buildCanonicalRequest(
            'POST',
            '/v1/send',
            $timestamp,
            $clientId,
            $idempotencyKey,
            $recipientToken
        );
        $signature = $service->signRequest($canonical, $clientSecret);

        // Check if config or metadata requested uncertain delivery simulation
        $simulateUncertain = ! empty($credentials['simulate_uncertain']);

        // 3. Dispatch to Gateway
        $response = $service->receiveSendRequest(
            'POST',
            '/v1/send',
            $timestamp,
            $clientId,
            $idempotencyKey,
            $recipientToken,
            $signature,
            $clientSecret,
            $simulateUncertain
        );

        if ($response['status'] === 200) {
            return ProviderResult::success($response['body']['message_id']);
        }

        if ($response['status'] === 202) {
            return ProviderResult::uncertainDelivery(
                $response['body']['message'] ?? 'Dispatched to Android device; carrier handset ACK pending.',
                $response['body']['partial_message_id'] ?? null
            );
        }

        $errorMsg = $response['body']['error'] ?? 'Gateway dispatch error';
        return ProviderResult::terminalFailure($errorMsg);
    }
}
