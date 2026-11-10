<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Crypt;

class SatellitePairingTrust extends Model
{
    use HasFactory;

    protected $table = 'satellite_pairing_trust';

    protected $fillable = [
        'deployment_uuid',
        'deployment_name',
        'environment',
        'satellite_public_key',
        'satellite_private_key_ciphertext',
        'central_issuer',
        'central_public_key',
        'central_signing_kid',
        'central_fingerprint',
        'pairing_status',
        'last_successful_sync_at',
        'last_error_message',
        'metadata',
    ];

    protected $casts = [
        'metadata' => 'array',
        'last_successful_sync_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * Store private key encrypted at rest. Never stored in plaintext.
     */
    public function setPrivateKey(string $rawPrivateKeyBase64): self
    {
        $this->satellite_private_key_ciphertext = Crypt::encryptString($rawPrivateKeyBase64);

        return $this;
    }

    /**
     * Decrypt and return the raw Base64 private key.
     */
    public function getPrivateKey(): ?string
    {
        if (empty($this->satellite_private_key_ciphertext)) {
            return null;
        }

        try {
            return Crypt::decryptString($this->satellite_private_key_ciphertext);
        } catch (\Throwable) {
            return null;
        }
    }

    public function isPaired(): bool
    {
        return in_array($this->pairing_status, ['paired', 'connected'], true)
            && ! empty($this->central_public_key)
            && ! empty($this->satellite_public_key);
    }

    public function isRevoked(): bool
    {
        return $this->pairing_status === 'revoked';
    }

    public function isDegraded(): bool
    {
        return $this->pairing_status === 'degraded';
    }

    /**
     * Get active singleton trust record for this deployment.
     */
    public static function current(): ?self
    {
        return static::latest('id')->first();
    }
}

