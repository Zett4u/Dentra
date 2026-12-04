<?php

namespace App\Domains\Identity\Services;

use App\Domains\Notification\Services\TransactionalEmailService;
use App\Exceptions\AccountLinkingRequiredException;
use App\Models\ExternalIdentity;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class ExternalIdentityService
{
    /**
     * Map or provision a user from validated Xoftware X JWT claims.
     * Enforces: NO automatic account linking by email.
     * Enforces: NO client-controlled dynamic tenant membership creation (F1 remediation).
     *
     * @param  array<string, mixed>  $claims
     * @param  int|null  $tenantId  Deprecated parameter; tenant memberships cannot be assigned via OIDC claims.
     * @return array{user: User, is_new: bool}
     */
    public function handleXoftwareLogin(array $claims, ?int $tenantId = null): array
    {
        $sub = (string) ($claims['sub'] ?? '');
        if (empty($sub)) {
            throw new \InvalidArgumentException("Missing 'sub' claim in JWT.");
        }

        // 1. Look up existing mapping by canonical issuer + subject (tolerant of usr_ prefix)
        $issuer = (string) ($claims['iss'] ?? 'xoftware_x');
        $cleanSub = str_starts_with($sub, 'usr_') ? substr($sub, 4) : $sub;
        $identity = ExternalIdentity::whereIn('issuer', ['xoftware_x', $issuer, rtrim($issuer, '/')])
            ->whereIn('subject', [$sub, $cleanSub, "usr_{$cleanSub}"])
            ->first();

        if ($identity && $identity->user) {
            if ($identity->user->role === 'patient') {
                throw new \DomainException('PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO');
            }

            if (($identity->user->status ?? 'active') !== 'active') {
                throw new \DomainException('USER_ACCOUNT_INACTIVE');
            }

            $identity->user->markAsCentralManaged();

            return [
                'user' => $identity->user,
                'is_new' => false,
            ];
        }

        // 2. First login: provision new User and ExternalIdentity atomically
        // Strict Invariant: Do NOT search by email to automatically merge accounts!
        return DB::transaction(function () use ($sub, $claims) {
            $email = $claims['email'] ?? "{$sub}@identity.xoftware.app";

            // Reject automatic account linking by email
            $existingUser = User::findByEmail($email);
            if ($existingUser) {
                throw new AccountLinkingRequiredException(
                    'An account with this email address already exists. Automatic account linking is strictly prohibited. Please authenticate with local credentials to explicitly link accounts.'
                );
            }

            $fullName = $claims['name'] ?? 'Universal User '.substr($sub, 0, 8);
            $parts = explode(' ', trim($fullName), 2);
            $firstName = $parts[0] ?: 'Universal';
            $lastName = $parts[1] ?? 'User';

            $user = new User([
                'first_name' => $firstName,
                'last_name' => $lastName,
                'role' => 'staff',
                'status' => 'active',
                'password' => null,
            ]);
            $user->auth_origin = User::AUTH_ORIGIN_CENTRAL_SSO;
            $user->setEmailAddress($email);
            $user->save();

            ExternalIdentity::create([
                'user_id' => $user->id,
                'issuer' => 'xoftware_x',
                'subject' => $sub,
                'linked_at' => now(),
            ]);

            try {
                app(SecurityAuditService::class)->logSecurityEvent(
                    actorType: 'user',
                    actorId: (int) $user->id,
                    action: 'external_identity.linked',
                    tenantId: null,
                    resourceType: 'user',
                    resourceId: (string) $user->id,
                    context: [
                        'issuer' => 'xoftware_x',
                        'subject' => $sub,
                        'subject_user_id' => (int) $user->id,
                        'email_masked' => TransactionalEmailService::maskEmail($email),
                    ],
                    subjectUserId: (int) $user->id
                );
            } catch (\Throwable) {
                // Non-blocking fallback
            }

            return [
                'user' => $user,
                'is_new' => true,
            ];
        });
    }
}
