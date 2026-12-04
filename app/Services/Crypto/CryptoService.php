<?php

namespace App\Services\Crypto;

use RuntimeException;

class CryptoService
{
    /**
     * Encrypt a string using AES-256-GCM and return a versioned JSON envelope per Gate 0 Part 5.2.
     */
    public function encryptEnvelope(string $plaintext, string $keyIdentifier = 'EMAIL_ENC_KEY_V1'): string
    {
        $rawKey = $this->resolveKey($keyIdentifier);
        $nonce = random_bytes(12); // 96-bit nonce for GCM
        $tag = '';

        $ciphertext = openssl_encrypt(
            $plaintext,
            'aes-256-gcm',
            $rawKey,
            OPENSSL_RAW_DATA,
            $nonce,
            $tag,
            '',
            16
        );

        if ($ciphertext === false) {
            throw new RuntimeException('Encryption failed.');
        }

        $envelope = [
            'v' => 1,
            'alg' => 'AES-256-GCM',
            'kid' => $keyIdentifier,
            'nonce' => base64_encode($nonce),
            'ct' => base64_encode($ciphertext),
            'tag' => base64_encode($tag),
        ];

        return json_encode($envelope, JSON_THROW_ON_ERROR);
    }

    /**
     * Decrypt a versioned JSON envelope.
     */
    public function decryptEnvelope(string $envelopeJson): string
    {
        $data = json_decode($envelopeJson, true);
        if (
            ! is_array($data)
            || (array_key_exists('v', $data) && $data['v'] !== 1)
            || ! is_string($data['alg'] ?? null)
            || ! is_string($data['kid'] ?? null)
            || ! is_string($data['nonce'] ?? null)
            || ! is_string($data['ct'] ?? null)
            || ! is_string($data['tag'] ?? null)
        ) {
            throw new RuntimeException('Invalid cryptographic envelope format.');
        }

        if ($data['alg'] !== 'AES-256-GCM') {
            throw new RuntimeException("Unsupported encryption algorithm: {$data['alg']}");
        }

        $rawKey = $this->resolveKey($data['kid']);
        $nonce = base64_decode($data['nonce'], true);
        $ciphertext = base64_decode($data['ct'], true);
        $tag = base64_decode($data['tag'], true);

        if ($nonce === false || $ciphertext === false || $tag === false) {
            throw new RuntimeException('Corrupted cryptographic envelope encoding.');
        }

        // AES-256-GCM requires a 96-bit nonce and full 128-bit authentication tag; reject truncated tags (CWE-354).
        if (strlen($nonce) !== 12 || strlen($tag) !== 16) {
            throw new RuntimeException('Invalid AES-256-GCM nonce or authentication tag length.');
        }

        $plaintext = openssl_decrypt(
            $ciphertext,
            'aes-256-gcm',
            $rawKey,
            OPENSSL_RAW_DATA,
            $nonce,
            $tag
        );

        if ($plaintext === false) {
            throw new RuntimeException('Decryption or authentication tag verification failed.');
        }

        return $plaintext;
    }

    /**
     * Compute a deterministic HMAC-SHA256 lookup hash for searchable encryption.
     */
    public function computeLookupHmac(string $value, string $keyIdentifier = 'EMAIL_LOOKUP_KEY_V1'): string
    {
        $rawKey = $this->resolveKey($keyIdentifier);
        $canonical = strtolower(trim($value));

        return hash_hmac('sha256', $canonical, $rawKey);
    }

    /**
     * Resolve and decode raw 256-bit key from configuration.
     */
    protected function resolveKey(string $keyIdentifier): string
    {
        $keyConfig = config("crypto.keys.{$keyIdentifier}");
        if (empty($keyConfig)) {
            throw new RuntimeException("Cryptographic key '{$keyIdentifier}' is not configured or revoked.");
        }

        $rawKey = $keyConfig;
        if (str_starts_with($keyConfig, 'base64:')) {
            $decoded = base64_decode(substr($keyConfig, 7), true);
            if ($decoded === false) {
                throw new RuntimeException("Cryptographic key '{$keyIdentifier}' contains invalid base64 encoding.");
            }
            $rawKey = $decoded;
        }

        if (strlen($rawKey) !== 32) {
            throw new RuntimeException("Cryptographic key '{$keyIdentifier}' must be exactly 32 bytes (256-bit). Actual length: ".strlen($rawKey));
        }

        return $rawKey;
    }
}
