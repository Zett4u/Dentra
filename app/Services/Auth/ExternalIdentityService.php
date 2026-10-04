<?php

namespace App\Services\Auth;

use App\Models\ExternalIdentity;
use App\Models\User;
use App\Services\Crypto\CryptoService;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

class ExternalIdentityService
{
    public function __construct(
        private readonly CryptoService $cryptoService
    ) {}

    /**
     * Find or create local user from validated OIDC identity in an atomic, idempotent transaction.
     * Prevents race conditions via application checks + database UNIQUE constraint.
     *
     * @param  string  $issuer  OIDC Issuer URL (e.g. 'https://xoftware.internal')
     * @param  string  $subject  OIDC User ID / sub claim
     * @param  array{first_name: string, last_name: string, email: string, phone?: ?string, role?: string}  $attributes
     */
    public function findOrCreateFromExternalIdentity(string $issuer, string $subject, array $attributes): User
    {
        // 1. Check if external identity already exists
        $existingIdentity = ExternalIdentity::with('user')
            ->where('issuer', $issuer)
            ->where('subject', $subject)
            ->first();

        if ($existingIdentity && $existingIdentity->user) {
            return $existingIdentity->user;
        }

        // 2. Perform atomic insert inside a transaction
        return DB::transaction(function () use ($issuer, $subject, $attributes) {
            // Re-check inside transaction (pessimistic lock)
            $existingIdentity = ExternalIdentity::with('user')
                ->where('issuer', $issuer)
                ->where('subject', $subject)
                ->lockForUpdate()
                ->first();

            if ($existingIdentity && $existingIdentity->user) {
                return $existingIdentity->user;
            }

            // Lookup existing user by email HMAC if user exists before linking
            $emailHmac = $this->cryptoService->computeLookupHmac($attributes['email'], 'EMAIL_LOOKUP_KEY_V1');
            $user = User::where('email_lookup_hmac', $emailHmac)->lockForUpdate()->first();

            if (! $user) {
                $user = new User([
                    'first_name' => $attributes['first_name'],
                    'middle_name' => $attributes['middle_name'] ?? null,
                    'last_name' => $attributes['last_name'],
                    'suffix' => $attributes['suffix'] ?? null,
                    'role' => $attributes['role'] ?? 'staff',
                    'status' => 'active',
                ]);
                $user->setEmailAddress($attributes['email']);
                if (! empty($attributes['phone'])) {
                    $user->setPhoneNumber($attributes['phone']);
                }
                $user->save();
            }

            try {
                ExternalIdentity::create([
                    'user_id' => $user->id,
                    'issuer' => $issuer,
                    'subject' => $subject,
                    'linked_at' => now(),
                ]);
            } catch (QueryException $e) {
                // If concurrent insert occurred, handle gracefully by returning existing identity's user
                if ($this->isDuplicateKeyException($e)) {
                    $identity = ExternalIdentity::with('user')
                        ->where('issuer', $issuer)
                        ->where('subject', $subject)
                        ->first();

                    if ($identity && $identity->user) {
                        return $identity->user;
                    }
                }
                throw $e;
            }

            return $user;
        });
    }

    protected function isDuplicateKeyException(QueryException $e): bool
    {
        $errorCode = $e->getCode();
        $message = $e->getMessage();

        return $errorCode === '23000'
            || str_contains($message, 'UNIQUE constraint failed')
            || str_contains($message, 'Duplicate entry');
    }
}
