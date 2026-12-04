<?php

namespace App\Services\Auth;

use App\Exceptions\AccountLinkingRequiredException;
use App\Exceptions\ExternalIdentityAlreadyLinkedException;
use App\Models\ExternalIdentity;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use App\Services\Crypto\CryptoService;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class ExternalIdentityService
{
    public function __construct(
        private readonly CryptoService $cryptoService
    ) {}

    /**
     * Find an existing external identity by issuer and subject.
     */
    public function findIdentity(string $issuer, string $subject): ?ExternalIdentity
    {
        return ExternalIdentity::with('user')
            ->where('issuer', $issuer)
            ->where('subject', $subject)
            ->first();
    }

    /**
     * Authenticate an existing external identity or register a brand-new user.
     *
     * SECURITY INVARIANT (Gate 3 Remediation):
     * Automatic email-based account linking is strictly prohibited. If an unauthenticated
     * external identity presents an email matching an existing local account, the system
     * fails closed and requires the user to authenticate first before explicitly linking.
     *
     * @param  string  $issuer  OIDC Issuer URL / Provider identifier (e.g. 'https://accounts.google.com')
     * @param  string  $subject  Stable provider user ID / sub claim
     * @param  array{first_name: string, last_name: string, email: string, middle_name?: ?string, suffix?: ?string, phone?: ?string, role?: string}  $attributes
     *
     * @throws AccountLinkingRequiredException If the email matches an existing user but no link exists.
     */
    public function findOrCreateFromExternalIdentity(string $issuer, string $subject, array $attributes): User
    {
        if (trim($issuer) === '' || trim($subject) === '') {
            throw new InvalidArgumentException('External identity issuer and subject are required.');
        }

        // 1. Check if external identity already exists (Fast read path)
        $existingIdentity = $this->findIdentity($issuer, $subject);

        if ($existingIdentity && $existingIdentity->user) {
            return $this->ensureActiveUser($existingIdentity->user);
        }

        // 2. Perform atomic lookup/creation inside a transaction with pessimistic locking
        return DB::transaction(function () use ($issuer, $subject, $attributes) {
            // Re-check inside transaction with pessimistic lock
            $existingIdentity = ExternalIdentity::with('user')
                ->where('issuer', $issuer)
                ->where('subject', $subject)
                ->lockForUpdate()
                ->first();

            if ($existingIdentity && $existingIdentity->user) {
                return $this->ensureActiveUser($existingIdentity->user);
            }

            // Lookup existing user by email HMAC
            $emailHmac = $this->cryptoService->computeLookupHmac($attributes['email'], 'EMAIL_LOOKUP_KEY_V1');
            $existingUser = User::where('email_lookup_hmac', $emailHmac)->lockForUpdate()->first();

            // FAIL-SAFE: If a local user exists with this email, reject automatic linking
            if ($existingUser) {
                throw new AccountLinkingRequiredException(
                    "An account with this email address already exists. Please log in with your credentials to manually link your {$issuer} account."
                );
            }

            // Brand-new registration from external identity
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

            try {
                ExternalIdentity::create([
                    'user_id' => $user->id,
                    'issuer' => $issuer,
                    'subject' => $subject,
                    'linked_at' => now(),
                ]);
            } catch (QueryException $e) {
                if ($this->isDuplicateKeyException($e)) {
                    $identity = $this->findIdentity($issuer, $subject);
                    if ($identity && $identity->user) {
                        return $this->ensureActiveUser($identity->user);
                    }
                }
                throw $e;
            }

            return $user;
        });
    }

    /**
     * Explicitly link an external identity to an authenticated, existing user account.
     *
     * SECURITY INVARIANT (Gate 3 Remediation):
     * Linking requires authenticated user intent. An unauthenticated session or third party
     * cannot attach an identity to another user's account.
     *
     * @param  User  $user  Active, authenticated user instance
     * @param  string  $issuer  Provider issuer identifier
     * @param  string  $subject  Provider subject ID
     *
     * @throws InvalidArgumentException If the user is unpersisted / unauthenticated.
     * @throws ExternalIdentityAlreadyLinkedException If the identity belongs to a different user.
     */
    public function linkAccount(User $user, string $issuer, string $subject): ExternalIdentity
    {
        if (! $user->exists || ! $user->id) {
            throw new InvalidArgumentException('An authenticated, persisted user is required to link an external identity.');
        }

        if (trim($issuer) === '' || trim($subject) === '') {
            throw new InvalidArgumentException('External identity issuer and subject are required.');
        }

        return DB::transaction(function () use ($user, $issuer, $subject) {
            // Check if identity already exists with lock
            $existingIdentity = ExternalIdentity::where('issuer', $issuer)
                ->where('subject', $subject)
                ->lockForUpdate()
                ->first();

            if ($existingIdentity) {
                if ((int) $existingIdentity->user_id === (int) $user->id) {
                    return $existingIdentity; // Idempotent success
                }

                throw new ExternalIdentityAlreadyLinkedException(
                    "This {$issuer} identity is already linked to another account."
                );
            }

            $identity = ExternalIdentity::create([
                'user_id' => $user->id,
                'issuer' => $issuer,
                'subject' => $subject,
                'linked_at' => now(),
            ]);

            $user->markAsCentralManaged();

            $actingUser = Auth::user();
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: $actingUser ? 'user' : 'system',
                actorId: $actingUser ? (int) $actingUser->id : null,
                action: 'external_identity.linked',
                tenantId: null,
                resourceType: 'external_identity',
                resourceId: (string) $identity->id,
                context: [
                    'issuer' => $issuer,
                    'subject_user_id' => (int) $user->id,
                ],
                subjectUserId: (int) $user->id,
                strict: true
            );

            return $identity;
        });
    }

    /**
     * Explicitly unlink an external identity from a user account while preserving
     * permanent Central-managed identity-origin classification and atomic audit logging.
     *
     * @throws InvalidArgumentException If user is unpersisted or cannot unlink.
     */
    public function unlinkAccount(User $user, string $issuer, string $subject, ?User $actor = null): bool
    {
        if (! $user->exists || ! $user->id) {
            throw new InvalidArgumentException('An authenticated user is required to unlink an external identity.');
        }

        return DB::transaction(function () use ($user, $issuer, $subject, $actor) {
            $identities = ExternalIdentity::where('user_id', $user->id)
                ->where('issuer', $issuer)
                ->where('subject', $subject)
                ->lockForUpdate()
                ->get();

            if ($identities->isEmpty()) {
                return false;
            }

            // Ensure account remains permanently Central-managed before removing links
            $user->markAsCentralManaged();

            $actingUser = $actor ?? Auth::user();
            $actorType = $actingUser ? 'user' : 'system';
            $actorId = $actingUser ? (int) $actingUser->id : null;
            $auditService = app(SecurityAuditService::class);

            foreach ($identities as $identity) {
                $identityId = (string) $identity->id;
                $identityIssuer = (string) $identity->issuer;

                // Delete quietly and log strictly inside the transaction so audit failure rolls back the unlink.
                $identity->deleteQuietly();

                $auditService->logSecurityEvent(
                    actorType: $actorType,
                    actorId: $actorId,
                    action: 'external_identity.deleted',
                    tenantId: null,
                    resourceType: 'external_identity',
                    resourceId: $identityId,
                    context: [
                        'issuer' => $identityIssuer,
                        'subject_user_id' => (int) $user->id,
                    ],
                    subjectUserId: (int) $user->id,
                    strict: true
                );
            }

            return true;
        });
    }

    protected function ensureActiveUser(User $user): User
    {
        if (($user->status ?? 'active') !== 'active') {
            throw new \DomainException('USER_ACCOUNT_INACTIVE');
        }

        return $user;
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
