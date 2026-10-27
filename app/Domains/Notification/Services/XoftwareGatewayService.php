<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\DTOs\ProviderResult;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use RuntimeException;

class XoftwareGatewayService
{
    public const TOKEN_TTL_SECONDS = 300; // 5-minute TTL

    /**
     * Issue an opaque, short-lived, single-use recipient token from Xoftware X PII authority.
     * Bound to tenant_id, patient_id, channel, purpose.
     */
    public function issueRecipientToken(int $tenantId, int $patientId, string $channel = 'sms', string $purpose = 'sms_delivery'): array
    {
        $token = 'rec_'.Str::random(40);
        $expiresAt = now()->addSeconds(self::TOKEN_TTL_SECONDS)->timestamp;

        $tokenData = [
            'token' => $token,
            'tenant_id' => $tenantId,
            'patient_id' => $patientId,
            'channel' => $channel,
            'purpose' => $purpose,
            'expires_at' => $expiresAt,
            'redeemed' => false,
        ];

        Cache::put("rec_token:{$token}", $tokenData, now()->addSeconds(self::TOKEN_TTL_SECONDS));

        return [
            'recipient_token' => $token,
            'expires_at' => $expiresAt,
            'single_use' => true,
        ];
    }

    /**
     * Compute canonical request string for Gateway request signing.
     * Format: HTTP_METHOD\nURL_PATH\ntimestamp\nclient_id\nidempotency_key\nrecipient_token
     */
    public function buildCanonicalRequest(
        string $httpMethod,
        string $urlPath,
        int|string $timestamp,
        string $clientId,
        string $idempotencyKey,
        string $recipientToken
    ): string {
        $parts = [
            strtoupper(trim($httpMethod)),
            trim($urlPath),
            trim((string) $timestamp),
            trim($clientId),
            trim($idempotencyKey),
            trim($recipientToken),
        ];

        return implode("\n", $parts);
    }

    /**
     * Compute signature for canonical request.
     */
    public function signRequest(string $canonicalRequest, string $clientSecret): string
    {
        return hash_hmac('sha256', $canonicalRequest, $clientSecret);
    }

    /**
     * Verify and process gateway send request (Gateway-side enforcement).
     *
     * @return array{status: int, body: array<string, mixed>}
     */
    public function receiveSendRequest(
        string $httpMethod,
        string $urlPath,
        int $timestamp,
        string $clientId,
        string $idempotencyKey,
        string $recipientToken,
        string $signature,
        string $clientSecret,
        bool $simulateCarrierUncertain = false
    ): array {
        // 1. Freshness check: timestamp must be within ±60 seconds
        $currentTs = now()->timestamp;
        if (abs($currentTs - $timestamp) > 60) {
            return [
                'status' => 401,
                'body' => ['error' => 'Timestamp drift exceeded ±60 seconds limit.'],
            ];
        }

        // 2. Canonical request & Signature verification using hash_equals
        $canonical = $this->buildCanonicalRequest(
            $httpMethod,
            $urlPath,
            $timestamp,
            $clientId,
            $idempotencyKey,
            $recipientToken
        );
        $expectedSignature = $this->signRequest($canonical, $clientSecret);

        if (! hash_equals($expectedSignature, $signature)) {
            return [
                'status' => 401,
                'body' => ['error' => 'Invalid gateway request signature.'],
            ];
        }

        // 3. Replay protection on idempotency key
        $replayKey = "gateway_replay:{$clientId}:{$idempotencyKey}";
        if (Cache::has($replayKey)) {
            return [
                'status' => 409,
                'body' => ['error' => 'Duplicate idempotency key detected.'],
            ];
        }

        // 4. Recipient token verification (single-use, 5-minute TTL)
        $tokenData = Cache::get("rec_token:{$recipientToken}");
        if (! $tokenData) {
            return [
                'status' => 401,
                'body' => ['error' => 'Invalid or expired recipient token.'],
            ];
        }

        if ($tokenData['redeemed'] === true) {
            // Single-use enforcement: second redemption returns 410 Gone (G5-25)
            return [
                'status' => 410,
                'body' => ['error' => 'Recipient token has already been redeemed (single-use violation).'],
            ];
        }

        // Mark token redeemed immediately
        $tokenData['redeemed'] = true;
        Cache::put("rec_token:{$recipientToken}", $tokenData, now()->addSeconds(self::TOKEN_TTL_SECONDS));
        Cache::put($replayKey, true, now()->addHours(24));

        // 5. Check if uncertain delivery simulation
        if ($simulateCarrierUncertain) {
            $partialId = 'gw_part_'.Str::random(24);
            return [
                'status' => 202,
                'body' => [
                    'status' => 'uncertain_delivery',
                    'partial_message_id' => $partialId,
                    'message' => 'Dispatched to Android device; carrier handset ACK pending.',
                ],
            ];
        }

        $messageId = 'gw_msg_'.Str::random(24);
        return [
            'status' => 200,
            'body' => [
                'status' => 'success',
                'message_id' => $messageId,
            ],
        ];
    }
}
