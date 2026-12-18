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
        $appKey = (string) config('app.key');
        if ($appKey === '') {
            throw new RuntimeException('APP_KEY must be configured to sign action tokens.');
        }
        $signature = hash_hmac('sha256', $encodedPayload, $appKey);

        return "{$encodedPayload}.{$signature}";
    }

    /**
     * Cryptographically verify signature, payload integrity, and expiration without consuming the token.
     * Allows callers to load authoritative DB state (e.g., Appointment.revision) before version binding.
     *
     * @return array{tenant_id: int, appointment_id: int, appointment_version: int, action: string, nonce: string}
     */
    public function verifyAndDecodeToken(string $token): array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            throw new InvalidArgumentException('Invalid action token format.');
        }

        [$encodedPayload, $signature] = $parts;

        // 1. Verify HMAC signature
        $appKey = (string) config('app.key');
        if ($appKey === '') {
            throw new RuntimeException('APP_KEY must be configured to verify action tokens.');
        }
        $expectedSignature = hash_hmac('sha256', $encodedPayload, $appKey);
        if (! hash_equals($expectedSignature, $signature)) {
            throw new RuntimeException('Action token signature verification failed (tampered).');
        }

        // 2. Decode payload
        $json = base64_decode(strtr($encodedPayload, '-_', '+/'));
        $payload = json_decode($json, true);
        if (! is_array($payload) || ! isset($payload['tenant_id'], $payload['appointment_id'], $payload['action'], $payload['nonce'], $payload['expires_at'], $payload['appointment_version'])) {
            throw new RuntimeException('Malformed action token payload.');
        }

        // 3. Expiration check
        if (now()->timestamp > (int) $payload['expires_at']) {
            throw new RuntimeException('Action token has expired.');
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
     * Validate and resolve the action token against the current appointment version.
     * Rejects tampered, expired, consumed, or version-mismatched tokens.
     *
     * @return array{tenant_id: int, appointment_id: int, appointment_version: int, action: string, nonce: string}
     */
    public function validateToken(string $token, int $currentAppointmentVersion): array
    {
        $decoded = $this->verifyAndDecodeToken($token);

        // 4. Single-use consumption check
        $consumedKey = "action_token_consumed:{$decoded['nonce']}";
        if (Cache::has($consumedKey)) {
            throw new RuntimeException('Action token has already been consumed (single-use).');
        }

        // 5. Version-binding check (Rescheduled appointments invalidate prior tokens)
        if ($decoded['appointment_version'] !== $currentAppointmentVersion) {
            throw new RuntimeException("Action token is bound to appointment version {$decoded['appointment_version']}, but current version is {$currentAppointmentVersion}. Token is invalid.");
        }

        return $decoded;
    }

    /**
     * Atomically consume the token to enforce single-use semantics (prevents TOCTOU replay race).
     */
    public function consumeToken(array $validatedPayload): void
    {
        $nonce = $validatedPayload['nonce'];
        $consumedKey = "action_token_consumed:{$nonce}";

        // Atomic add: fails closed if a concurrent request already claimed this nonce
        $claimed = Cache::add($consumedKey, true, now()->addDays(7));
        if (! $claimed) {
            throw new RuntimeException('Action token has already been consumed (single-use).');
        }
    }
}
