<?php

namespace App\Domains\Reminder\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;

class ActionTokenService
{
    /**
     * Generate an opaque, cryptographically signed, single-use action token.
     * Enforces NO-PHI in URLs and tokens.
     */
    public function generateToken(
        int $tenantId,
        int $appointmentId,
        int $appointmentVersion,
        string $action,
        int $ttlHours = 72
    ): string {
        if (! in_array($action, ['confirm', 'reschedule'], true)) {
            throw new InvalidArgumentException("Unsupported reminder action: {$action}");
        }

        $nonce = Str::random(32);
        $expiresAt = now()->addHours($ttlHours)->timestamp;

        $payload = [
            'tenant_id' => $tenantId,
            'appointment_id' => $appointmentId,
            'appointment_version' => $appointmentVersion,
            'action' => $action,
            'nonce' => $nonce,
            'expires_at' => $expiresAt,
        ];

        $encodedPayload = rtrim(strtr(base64_encode(json_encode($payload, JSON_THROW_ON_ERROR)), '+/', '-_'), '=');
        $signature = hash_hmac('sha256', $encodedPayload, config('app.key'));

        return "{$encodedPayload}.{$signature}";
    }

    /**
     * Validate and resolve the action token against the current appointment version.
     * Rejects tampered, expired, consumed, or version-mismatched tokens.
     *
     * @return array{tenant_id: int, appointment_id: int, appointment_version: int, action: string, nonce: string}
     */
    public function validateToken(string $token, int $currentAppointmentVersion): array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            throw new InvalidArgumentException('Invalid action token format.');
        }

        [$encodedPayload, $signature] = $parts;

        // 1. Verify HMAC signature
        $expectedSignature = hash_hmac('sha256', $encodedPayload, config('app.key'));
        if (! hash_equals($expectedSignature, $signature)) {
            throw new RuntimeException('Action token signature verification failed (tampered).');
        }

        // 2. Decode payload
        $json = base64_decode(strtr($encodedPayload, '-_', '+/'));
        $payload = json_decode($json, true);
        if (! is_array($payload) || ! isset($payload['nonce'], $payload['expires_at'], $payload['appointment_version'])) {
            throw new RuntimeException('Malformed action token payload.');
        }

        // 3. Expiration check
        if (now()->timestamp > (int) $payload['expires_at']) {
            throw new RuntimeException('Action token has expired.');
        }

        // 4. Single-use consumption check
        $consumedKey = "action_token_consumed:{$payload['nonce']}";
        if (Cache::has($consumedKey)) {
            throw new RuntimeException('Action token has already been consumed (single-use).');
        }

        // 5. Version-binding check (Rescheduled appointments invalidate prior tokens)
        if ((int) $payload['appointment_version'] !== $currentAppointmentVersion) {
            throw new RuntimeException("Action token is bound to appointment version {$payload['appointment_version']}, but current version is {$currentAppointmentVersion}. Token is invalid.");
        }

        return [
            'tenant_id' => (int) $payload['tenant_id'],
            'appointment_id' => (int) $payload['appointment_id'],
            'appointment_version' => (int) $payload['appointment_version'],
            'action' => (string) $payload['action'],
            'nonce' => (string) $payload['nonce'],
        ];
    }

    /**
     * Atomically consume the token to enforce single-use semantics.
     */
    public function consumeToken(array $validatedPayload): void
    {
        $nonce = $validatedPayload['nonce'];
        $consumedKey = "action_token_consumed:{$nonce}";

        // Persist consumed marker for 7 days
        Cache::put($consumedKey, true, now()->addDays(7));
    }
}
