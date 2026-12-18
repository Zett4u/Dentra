<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Exceptions\CredentialRevokedException;
use App\Models\TenantProviderCredential;
use RuntimeException;

class CredentialEncryptionService
{
    private const CIPHER = 'aes-256-gcm';

    public const DEFAULT_KEY_VERSION = 'kms-key-2026-q4';

    /**
     * Encrypt provider credentials into a self-describing JSON envelope.
     *
     * @param  array<string, mixed>  $credentials
     */
    public function encrypt(
        array $credentials,
        int $credentialVersion = 1,
        string $keyVersion = self::DEFAULT_KEY_VERSION
    ): string {
        $key = $this->resolveMasterKey($keyVersion);
        $iv = random_bytes(12); // 96-bit nonce for GCM
        $tag = '';

        $plaintext = json_encode($credentials, JSON_THROW_ON_ERROR);

        $ciphertext = openssl_encrypt(
            $plaintext,
            self::CIPHER,
            $key,
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            '',
            16
        );

        if ($ciphertext === false) {
            throw new RuntimeException('Failed to encrypt provider credentials via AES-256-GCM.');
        }

        $envelope = [
            'alg' => 'AES-256-GCM',
            'key_purpose' => 'provider_credential',
            'key_version' => $keyVersion,
            'credential_version' => $credentialVersion,
            'iv' => base64_encode($iv),
            'tag' => base64_encode($tag),
            'ciphertext' => base64_encode($ciphertext),
        ];

        return json_encode($envelope, JSON_THROW_ON_ERROR);
    }

    /**
     * Decrypt provider credentials from an envelope, checking lifecycle state.
     *
     * @return array<string, mixed>
     *
     * @throws CredentialRevokedException
     */
    public function decryptCredential(TenantProviderCredential $credential, bool $isInFlightRetry = false): array
    {
        // Enforce lifecycle rules
        if ($credential->isRevoked()) {
            throw new CredentialRevokedException(
                "Provider credential version {$credential->credential_version} has been revoked and cannot be used."
            );
        }

        if ($credential->isRetiring() && ! $isInFlightRetry) {
            // For new deliveries, retiring credentials should not be preferred unless in-flight retry
            // (still decryptable if resolved as active_rotating is absent)
        }

        return $this->decryptEnvelope($credential->credentials_enc);
    }

    /**
     * Decrypt raw JSON envelope.
     *
     * @return array<string, mixed>
     */
    public function decryptEnvelope(string $envelopeJson): array
    {
        $envelope = json_decode($envelopeJson, true, 512, JSON_THROW_ON_ERROR);

        if (! is_array($envelope) || ($envelope['alg'] ?? '') !== 'AES-256-GCM') {
            $alg = is_array($envelope) ? ($envelope['alg'] ?? '') : '';
            throw new RuntimeException("Unsupported credential encryption algorithm: {$alg}");
        }

        $keyVersion = is_string($envelope['key_version'] ?? null) ? $envelope['key_version'] : self::DEFAULT_KEY_VERSION;
        $key = $this->resolveMasterKey($keyVersion);

        $iv = is_string($envelope['iv'] ?? null) ? base64_decode($envelope['iv'], true) : false;
        $tag = is_string($envelope['tag'] ?? null) ? base64_decode($envelope['tag'], true) : false;
        $ciphertext = is_string($envelope['ciphertext'] ?? null) ? base64_decode($envelope['ciphertext'], true) : false;

        // Enforce 96-bit IV and full 128-bit GCM authentication tag to block truncated tag attacks.
        if ($iv === false || $tag === false || $ciphertext === false || strlen($iv) !== 12 || strlen($tag) !== 16 || $ciphertext === '') {
            throw new RuntimeException('Malformed credential encryption envelope.');
        }

        $plaintext = openssl_decrypt(
            $ciphertext,
            self::CIPHER,
            $key,
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );

        if ($plaintext === false) {
            throw new RuntimeException('AES-256-GCM decryption failed: authentication tag mismatch or corrupt ciphertext.');
        }

        return json_decode($plaintext, true, 512, JSON_THROW_ON_ERROR);
    }

    /**
     * Sanitize sensitive strings (API keys, secrets, tokens) from error messages or logs.
     */
    public static function sanitizeError(?string $message): ?string
    {
        if ($message === null) {
            return null;
        }

        // Strip Bearer tokens
        $sanitized = preg_replace('/Bearer\s+[A-Za-z0-9\-\._~\+\/]+=*/i', 'Bearer [REDACTED]', $message);

        // Strip API keys matching common key/secret patterns
        $sanitized = preg_replace('/(key|secret|token|password|auth|api_key)=([^\s&]+)/i', '$1=[REDACTED]', $sanitized);

        // Strip long hex/base64 strings that look like API secrets (32+ chars)
        $sanitized = preg_replace('/\b[a-f0-9]{32,64}\b/i', '[REDACTED_HASH]', $sanitized);

        return $sanitized;
    }

    private function resolveMasterKey(string $keyVersion): string
    {
        $raw = (string) config('app.key');
        if (str_starts_with($raw, 'base64:')) {
            $decoded = base64_decode(substr($raw, 7), true);
            $raw = $decoded === false ? '' : $decoded;
        }
        if ($raw === '') {
            throw new RuntimeException('APP_KEY must be configured for CredentialEncryptionService.');
        }

        return hash('sha256', $raw.':'.$keyVersion, true);
    }
}
