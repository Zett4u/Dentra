<?php

namespace App\Http\Controllers\Api;

use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Notification\Services\ProviderWebhookProcessor;
use App\Http\Controllers\Controller;
use App\Models\TenantProviderConfig;
use App\Models\TenantProviderCredential;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class ProviderWebhookController extends Controller
{
    private const ALLOWED_CHANNELS = ['email', 'sms', 'messenger', 'push'];

    private const MAX_TIMESTAMP_DRIFT_SECONDS = 300;

    public function __construct(
        private readonly ProviderWebhookProcessor $processor
    ) {}

    public function handle(string $channel, string $driver, Request $request): JsonResponse
    {
        $normalizedChannel = strtolower(trim($channel));
        $normalizedDriver = strtolower(trim($driver));

        if (! in_array($normalizedChannel, self::ALLOWED_CHANNELS, true) || ! preg_match('/^[a-z0-9_-]{2,40}$/', $normalizedDriver)) {
            return response()->json(['error' => 'INVALID_PROVIDER_ROUTE'], 400);
        }

        $validated = $request->validate([
            'provider_account_id' => ['nullable', 'string', 'max:120'],
            'provider_message_id' => ['nullable', 'string', 'max:191'],
            'message_id' => ['nullable', 'string', 'max:191'],
            'id' => ['nullable', 'string', 'max:191'],
            'event_type' => ['nullable', 'string', 'max:64'],
            'event' => ['nullable', 'string', 'max:64'],
            'recipient' => ['nullable', 'string', 'max:255'],
            'recipient_reference' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:64'],
            'email' => ['nullable', 'string', 'max:255'],
            'reason' => ['nullable', 'string', 'max:255'],
            'error' => ['nullable', 'string', 'max:255'],
            'timestamp' => ['nullable'],
        ]);

        $providerAccountId = (string) ($validated['provider_account_id'] ?? $request->header('X-Provider-Account-Id', ''));
        $providerMessageId = (string) ($validated['provider_message_id'] ?? $validated['message_id'] ?? $validated['id'] ?? '');
        $eventType = (string) ($validated['event_type'] ?? $validated['event'] ?? 'delivered');
        $recipientRef = $validated['recipient'] ?? $validated['recipient_reference'] ?? $validated['phone'] ?? $validated['email'] ?? null;

        if ($providerMessageId === '') {
            return response()->json(['error' => 'Missing provider_message_id'], 400);
        }

        // SEC-S7-P0-01: Fail-closed cryptographic HMAC signature verification before any state mutation
        $secrets = $this->resolveVerificationSecrets($normalizedChannel, $normalizedDriver, $providerAccountId);
        if ($secrets === []) {
            Log::warning('Provider webhook rejected: no webhook verification secret configured.', [
                'channel' => $normalizedChannel,
                'driver' => $normalizedDriver,
            ]);

            return response()->json([
                'error' => 'PROVIDER_WEBHOOK_UNCONFIGURED',
                'message' => 'Provider webhook verification is not configured for this driver.',
            ], 403);
        }

        $providedSignature = (string) (
            $request->header('X-Provider-Signature')
            ?? $request->header('X-Webhook-Signature')
            ?? $request->header('X-Signature-HMAC-SHA256')
            ?? ''
        );

        if ($providedSignature === '') {
            return response()->json([
                'error' => 'MISSING_WEBHOOK_SIGNATURE',
                'message' => 'Missing cryptographic provider webhook signature.',
            ], 401);
        }

        $timestampHeader = $request->header('X-Provider-Timestamp') ?? $request->header('X-Webhook-Timestamp');
        $rawBody = (string) $request->getContent();

        if (! $this->verifyProviderHmac($rawBody, $providedSignature, $timestampHeader, $secrets)) {
            Log::warning('Provider webhook rejected: invalid signature or expired timestamp.', [
                'channel' => $normalizedChannel,
                'driver' => $normalizedDriver,
                'ip' => $request->ip(),
            ]);

            return response()->json([
                'error' => 'INVALID_WEBHOOK_SIGNATURE',
                'message' => 'Provider webhook signature verification failed.',
            ], 401);
        }

        if ($providerAccountId === '') {
            $providerAccountId = 'default_account';
        }

        try {
            $result = $this->processor->ingest(
                $normalizedChannel,
                $normalizedDriver,
                $providerAccountId,
                $providerMessageId,
                $eventType,
                $validated,
                $recipientRef !== null ? (string) $recipientRef : null
            );
        } catch (RuntimeException) {
            return response()->json([
                'error' => 'PROVIDER_TENANT_UNRESOLVED',
                'message' => 'Unable to resolve an authorized clinic tenant for this provider webhook.',
            ], 404);
        }

        return response()->json($result, 200);
    }

    /**
     * Resolve configured webhook verification secrets for the driver or matched tenant provider config.
     *
     * @return list<string>
     */
    private function resolveVerificationSecrets(string $channel, string $driver, string $providerAccountId): array
    {
        $secrets = [];

        $candidates = [
            config("services.provider_webhooks.drivers.{$driver}"),
            config("services.provider_webhooks.{$driver}.secret"),
            config("services.{$driver}.webhook_secret"),
            config('services.provider_webhooks.secret'),
        ];

        foreach ($candidates as $candidate) {
            if (is_string($candidate)) {
                $trimmed = trim($candidate);
                if ($trimmed !== '' && ! in_array($trimmed, $secrets, true)) {
                    $secrets[] = $trimmed;
                }
            }
        }

        if ($providerAccountId !== '') {
            try {
                $config = TenantProviderConfig::where('provider_account_id', $providerAccountId)
                    ->where('channel', $channel)
                    ->where('driver', $driver)
                    ->where('status', 'active')
                    ->first();

                if ($config) {
                    $credential = TenantProviderCredential::where('provider_config_id', $config->id)
                        ->where('lifecycle', 'active')
                        ->orderByDesc('credential_version')
                        ->first();

                    if ($credential && ! empty($credential->credentials_enc)) {
                        $decrypted = app(CredentialEncryptionService::class)->decrypt($credential->credentials_enc);
                        $accountSecret = $decrypted['webhook_secret'] ?? null;
                        if (is_string($accountSecret) && trim($accountSecret) !== '' && ! in_array(trim($accountSecret), $secrets, true)) {
                            $secrets[] = trim($accountSecret);
                        }
                    }
                }
            } catch (\Throwable) {
                // Fail closed if credential decryption fails
            }
        }

        return $secrets;
    }

    /**
     * @param  list<string>  $secrets
     */
    private function verifyProviderHmac(string $rawBody, string $providedSignature, ?string $timestampHeader, array $secrets): bool
    {
        $normalizedSig = trim($providedSignature);
        if (str_starts_with($normalizedSig, 'sha256=')) {
            $normalizedSig = substr($normalizedSig, 7);
        }

        if ($timestampHeader !== null && trim($timestampHeader) !== '') {
            if (! ctype_digit(trim($timestampHeader))) {
                return false;
            }

            $timestampInt = (int) trim($timestampHeader);
            if (abs(time() - $timestampInt) > self::MAX_TIMESTAMP_DRIFT_SECONDS) {
                return false;
            }

            foreach ($secrets as $secret) {
                $expected = hash_hmac('sha256', "{$timestampInt}.{$rawBody}", $secret);
                if (hash_equals($expected, $normalizedSig)) {
                    return true;
                }
            }

            return false;
        }

        foreach ($secrets as $secret) {
            $expected = hash_hmac('sha256', $rawBody, $secret);
            if (hash_equals($expected, $normalizedSig)) {
                return true;
            }
        }

        return false;
    }
}
