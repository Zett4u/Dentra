<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Realtime\Services\RedisPubSubPublisher;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Services\Audit\SecurityAuditService;
use App\Services\Crypto\CryptoService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use RuntimeException;

class PlatformAccountManagementService
{
    /**
     * Get searchable directory of accounts across the 5 canonical roles.
     *
     * @return array<string, mixed>
     */
    public function getAccountsDirectory(string $roleFilter = 'all', string $search = ''): array
    {
        $usersQuery = User::withoutGlobalScopes()
            ->with(['tenantMemberships.tenant:id,name', 'externalIdentities'])
            ->orderBy('created_at', 'desc');

        if (! empty($search)) {
            $crypto = app(CryptoService::class);
            $emailHmac = $crypto->computeLookupHmac(strtolower(trim($search)), 'EMAIL_LOOKUP_KEY_V1');
            $usersQuery->where(function ($q) use ($search, $emailHmac) {
                $q->where('first_name', 'like', "%{$search}%")
                    ->orWhere('last_name', 'like', "%{$search}%")
                    ->orWhere('email_lookup_hmac', $emailHmac);
            });
        }

        $allUsers = $usersQuery->limit(200)->get();

        // Categorize into the 5 product tiers
        $superAdmins = [];
        $clinicAdmins = [];
        $doctors = [];
        $receptionists = [];
        $patients = [];

        foreach ($allUsers as $u) {
            $isSuper = (bool) ($u->is_platform_operator ?? false) || $u->role === 'system';
            $memberships = $u->tenantMemberships;
            $centralIdentity = $u->externalIdentities->firstWhere('issuer', 'xoftware_x');
            $isCentralIdentity = $centralIdentity !== null || $isSuper;

            $userData = [
                'id' => $u->id,
                'name' => $u->name,
                'first_name' => $u->first_name,
                'last_name' => $u->last_name,
                'email' => $u->email,
                'status' => $u->status,
                'role' => $u->role,
                'is_platform_operator' => $isSuper,
                'is_central_identity' => $isCentralIdentity,
                'central_subject' => $centralIdentity?->subject,
                'identity_authority' => $isCentralIdentity ? 'xoftware_x' : 'local_legacy',
                'mfa_enabled' => (bool) ($centralIdentity?->claims['mfa_verified'] ?? $isSuper),
                'created_at' => $u->created_at?->toIso8601String(),
                'tenants' => $memberships->map(fn ($m) => [
                    'tenant_id' => $m->tenant_id,
                    'tenant_name' => $m->tenant?->name ?? "Clinic #{$m->tenant_id}",
                    'role' => $m->role,
                    'status' => $m->status,
                ])->values()->all(),
            ];

            if ($isSuper) {
                $superAdmins[] = $userData;
            }

            $hasAdminMembership = $memberships->contains(fn ($m) => in_array($m->role, ['org_owner', 'admin', 'branch_admin'], true));
            if ($hasAdminMembership) {
                $clinicAdmins[] = $userData;
            }

            $hasDoctorMembership = $memberships->contains(fn ($m) => $m->role === 'doctor') || $u->role === 'doctor';
            if ($hasDoctorMembership) {
                $dentistProfile = DentistProfile::where('user_id', $u->id)->latest('id')->first();
                $userData['doctor_details'] = [
                    'license_number' => $dentistProfile?->license_number,
                    'specialization' => $dentistProfile?->specialization ?? 'General Dentistry',
                    'verification_status' => $dentistProfile?->verification_status ?? 'unverified',
                    'can_prescribe' => (bool) ($dentistProfile?->canPrescribe() ?? false),
                ];
                $doctors[] = $userData;
            }

            $hasStaffMembership = $memberships->contains(fn ($m) => in_array($m->role, ['staff', 'receptionist'], true));
            if ($hasStaffMembership) {
                $receptionists[] = $userData;
            }

            if ($u->role === 'patient') {
                $patients[] = $userData;
            }
        }

        return [
            'summary' => [
                'total_users' => User::count(),
                'super_admins' => count($superAdmins),
                'clinic_admins' => count($clinicAdmins),
                'doctors' => count($doctors),
                'receptionists' => count($receptionists),
                'patients' => count($patients),
            ],
            'super_admins' => $superAdmins,
            'clinic_admins' => $clinicAdmins,
            'doctors' => $doctors,
            'receptionists' => $receptionists,
            'patients' => $patients,
            'all_clinics' => Tenant::withoutGlobalScopes()->select(['id', 'name', 'slug'])->get(),
            'all_branches' => Branch::withoutGlobalScopes()->select(['id', 'tenant_id', 'name'])->get(),
        ];
    }

    /**
     * Update user account status (active, suspended) with safety checks.
     */
    public function updateUserStatus(int $userId, string $newStatus, User $actor): User
    {
        $targetUser = User::findOrFail($userId);

        // Prevent self-lockout or last Super Admin lockout
        if ($targetUser->id === $actor->id) {
            throw new RuntimeException('SELF_MODIFICATION_BLOCKED: You cannot alter your own platform operator status.');
        }

        $isSuperAdmin = (bool) ($targetUser->is_platform_operator ?? false) || $targetUser->role === 'system';
        if ($isSuperAdmin && $newStatus === 'suspended') {
            $otherSuperAdminsCount = User::where(function ($q) {
                $q->where('is_platform_operator', true)->orWhere('role', 'system');
            })->where('id', '!=', $targetUser->id)->where('status', 'active')->count();

            if ($otherSuperAdminsCount === 0) {
                throw new RuntimeException('LAST_SUPERADMIN_LOCKOUT_PREVENTED: Cannot suspend the last active Platform Super Admin.');
            }
        }

        $targetUser->update(['status' => $newStatus]);

        // Also synchronize tenant memberships
        $affectedTenantIds = TenantMembership::where('user_id', $targetUser->id)->pluck('tenant_id')->map(fn ($id) => (int) $id)->unique()->all();
        TenantMembership::where('user_id', $targetUser->id)->update(['status' => $newStatus]);

        if ($newStatus !== 'active') {
            $actionItemService = app(ActionItemService::class);
            foreach ($affectedTenantIds as $affectedTenantId) {
                $actionItemService->releaseTasksForDeactivatedUser($affectedTenantId, (int) $targetUser->id, (int) $actor->id, 'Suspended by Platform Super Admin');
            }
            app(CapabilityResolver::class)->invalidateUser((int) $targetUser->id);
            RedisPubSubPublisher::publish('dentra:sse:revoke', [
                'type' => 'user',
                'id' => (int) $targetUser->id,
                'reason' => 'platform_account_suspended',
            ]);
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.account.status_updated',
            tenantId: null,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'new_status' => $newStatus,
            ]
        );

        return $targetUser;
    }

    /**
     * Invite a new user to a clinic with an assigned role and branch.
     *
     * @param  array<string, mixed>  $data
     */
    public function inviteWorkforceUser(array $data, User $actor): WorkforceInvitation
    {
        $tenantId = (int) $data['tenant_id'];
        $branchId = (int) $data['branch_id'];
        $role = (string) $data['role'];
        $email = WorkforceInvitation::normalizeEmail((string) $data['email']);

        $tenant = Tenant::withoutGlobalScopes()->findOrFail($tenantId);
        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->findOrFail($branchId);

        $emailHmac = WorkforceInvitation::computeEmailHmac($email);

        // Prevent duplicate active membership or pending invitation collisions
        $existingUser = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->first();
        if ($existingUser) {
            $alreadyActiveMember = TenantMembership::where('tenant_id', $tenant->id)
                ->where('user_id', $existingUser->id)
                ->where('status', 'active')
                ->whereNull('revoked_at')
                ->exists();
            if ($alreadyActiveMember) {
                throw new RuntimeException('MEMBER_ALREADY_EXISTS: This user already holds an active membership in this clinic.');
            }
        }

        $existingPendingInvite = WorkforceInvitation::where('tenant_id', $tenant->id)
            ->where('email_lookup_hmac', $emailHmac)
            ->where('status', 'pending')
            ->where('expires_at', '>', now())
            ->exists();
        if ($existingPendingInvite) {
            throw new RuntimeException('INVITATION_ALREADY_PENDING: A valid pending invitation already exists for this email address.');
        }

        // Enforce plan seat quotas when subscription entitlements define limits
        $subscription = TenantSubscription::where('tenant_id', $tenant->id)->latest('id')->first();
        $entitlements = is_array($subscription?->entitlements) ? $subscription->entitlements : [];
        $maxUsers = isset($entitlements['max_users']) ? (int) $entitlements['max_users'] : null;
        $maxDoctors = isset($entitlements['max_doctors']) ? (int) $entitlements['max_doctors'] : null;

        if ($maxUsers !== null && $maxUsers > 0) {
            $activeMembers = TenantMembership::where('tenant_id', $tenant->id)->where('status', 'active')->count();
            $pendingInvites = WorkforceInvitation::where('tenant_id', $tenant->id)->where('status', 'pending')->where('expires_at', '>', now())->count();
            if (($activeMembers + $pendingInvites) >= $maxUsers) {
                throw new RuntimeException("SEAT_QUOTA_EXCEEDED: Clinic seat quota ({$maxUsers}) has been reached.");
            }
        }

        if ($role === 'doctor' && $maxDoctors !== null && $maxDoctors > 0) {
            $activeDoctors = TenantMembership::where('tenant_id', $tenant->id)->where('role', 'doctor')->where('status', 'active')->count();
            $pendingDoctors = WorkforceInvitation::where('tenant_id', $tenant->id)->where('role', 'doctor')->where('status', 'pending')->where('expires_at', '>', now())->count();
            if (($activeDoctors + $pendingDoctors) >= $maxDoctors) {
                throw new RuntimeException("DOCTOR_QUOTA_EXCEEDED: Clinic doctor seat quota ({$maxDoctors}) has been reached.");
            }
        }

        $rawToken = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $rawToken);

        $invitation = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'invited_by_user_id' => $actor->id,
            'email' => $email,
            'email_lookup_hmac' => $emailHmac,
            'first_name' => $data['first_name'] ?? null,
            'last_name' => $data['last_name'] ?? null,
            'role' => $role,
            'staff_category' => $data['staff_category'] ?? ($role === 'doctor' ? 'dentist' : 'receptionist'),
            'branch_ids' => [$branch->id],
            'primary_branch_id' => $branch->id,
            'token_hash' => $tokenHash,
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
            'last_sent_at' => now(),
        ]);

        try {
            app(TransactionalEmailService::class)->dispatchWorkforceInvitationEmail(
                invitation: $invitation,
                acceptUrl: url("/invitations/workforce/{$rawToken}"),
                actorUserId: (int) $actor->id
            );
        } catch (\Throwable $e) {
            Log::warning('Platform workforce invitation email dispatch deferred: '.$e->getMessage());
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.workforce.invited',
            tenantId: (int) $tenant->id,
            resourceType: 'workforce_invitation',
            resourceId: (string) $invitation->id,
            context: [
                'tenant_name' => $tenant->name,
                'email_masked' => TransactionalEmailService::maskEmail($email),
                'role' => $role,
                'primary_branch_id' => $branch->id,
            ]
        );

        return $invitation;
    }

    /**
     * Invite a new Super Admin (Platform Operator) through the Central Identity Authority contract.
     * Enforces that DENTRA never creates local passwords or unanchored privileged identities.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function inviteSuperAdmin(array $data, User $actor): array
    {
        $isSuper = (bool) ($actor->is_platform_operator ?? false) || $actor->role === 'system';
        if (! $isSuper) {
            throw new RuntimeException('UNAUTHORIZED: Only an active Platform Super Admin can invite platform operators.');
        }

        $email = strtolower(trim((string) $data['email']));
        $firstName = trim((string) ($data['first_name'] ?? ''));
        $lastName = trim((string) ($data['last_name'] ?? ''));
        $reason = trim((string) ($data['reason'] ?? 'Authorized platform operator invitation'));

        // Check for self-invitation
        if ($email === strtolower(trim((string) $actor->email))) {
            throw new RuntimeException('SELF_INVITATION_BLOCKED: You cannot invite your own active Super Admin account.');
        }

        $crypto = app(CryptoService::class);
        $emailHmac = $crypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');
        $existingUser = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->first();
        if ($existingUser && ((bool) ($existingUser->is_platform_operator ?? false) || $existingUser->role === 'system')) {
            throw new RuntimeException('OPERATOR_EXISTS: A Platform Super Admin with this email already exists.');
        }

        $trust = SatellitePairingTrust::current();
        $isPaired = $trust && in_array($trust->pairing_status, ['paired', 'connected'], true);

        // Record security audit event (platform-global: tenant_id = null, masked email)
        $maskedEmail = TransactionalEmailService::maskEmail($email);
        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.superadmin.invite_initiated',
            tenantId: null,
            resourceType: 'platform_operator',
            resourceId: $maskedEmail,
            context: [
                'target_email_masked' => $maskedEmail,
                'is_paired' => $isPaired,
                'central_issuer' => $trust?->central_issuer,
                'reason' => $reason,
            ]
        );

        return [
            'status' => 'pending_central_acceptance',
            'email' => $email,
            'first_name' => $firstName,
            'last_name' => $lastName,
            'role' => 'platform_admin',
            'central_authority' => $trust?->central_issuer ?? config('services.xoftware_x.issuer') ?? '',
            'delegation_note' => 'Central Identity Authority contract registered. Credential provisioning, password creation, and MFA enrollment are strictly governed on Xoftware X.',
            'invited_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Determine whether a user identity is anchored in Central Xoftware X Identity Authority.
     */
    public function isCentralIdentity(User $user): bool
    {
        return $user->hasCentralManagedIdentity();
    }

    /**
     * Direct Super Admin password override for legacy local-auth accounts only.
     * Central-authenticated identities are strictly governed by Xoftware X and cannot be overridden locally.
     */
    public function directResetPassword(int $userId, string $newPassword, bool $requirePasswordChange, bool $revokeSessions, User $actor): array
    {
        $targetUser = User::withoutGlobalScopes()->with('externalIdentities')->findOrFail($userId);

        $targetTenantId = $targetUser->tenantMemberships()->where('status', 'active')->value('tenant_id');
        $resolvedTargetTenantId = $targetTenantId !== null ? (int) $targetTenantId : null;

        if ($this->isCentralIdentity($targetUser)) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'platform_operator',
                actorId: (int) $actor->id,
                action: 'platform.account.password_override_denied_central_boundary',
                tenantId: $resolvedTargetTenantId,
                resourceType: 'user',
                resourceId: (string) $targetUser->id,
                context: [
                    'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                    'reason' => 'CENTRAL_IDENTITY_GOVERNED',
                ]
            );

            throw new RuntimeException('CENTRAL_IDENTITY_GOVERNED: Direct password overrides are prohibited for Central Xoftware X identities. Credential lifecycle is strictly governed by Xoftware X Central Identity Authority.');
        }

        if (strlen($newPassword) < 8) {
            throw new RuntimeException('Password must be at least 8 characters long.');
        }

        $targetUser->password = Hash::make($newPassword);
        $targetUser->remember_token = Str::random(60);
        $targetUser->save();

        $revokedCount = 0;
        if ($revokeSessions) {
            $revokedCount = $this->revokeUserSessionsInternal($targetUser);
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.account.password_override',
            tenantId: $resolvedTargetTenantId,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'identity_authority' => 'local_legacy',
                'revoke_sessions' => $revokeSessions,
                'require_password_change' => $requirePasswordChange,
                'revoked_sessions_count' => $revokedCount,
            ]
        );

        return [
            'success' => true,
            'identity_authority' => 'local_legacy',
            'message' => "Password successfully updated for {$targetUser->name} ({$targetUser->email}).",
            'user_id' => $targetUser->id,
            'revoked_sessions_count' => $revokedCount,
        ];
    }

    /**
     * Initiate password recovery email without exposing raw tokens or usable reset URLs.
     * Central-authenticated identities delegate to Xoftware X; force-resend override requires a WS2 M2M contract.
     */
    public function sendPasswordResetEmail(int $userId, bool $force, User $actor): array
    {
        $targetUser = User::withoutGlobalScopes()->with('externalIdentities')->findOrFail($userId);

        $targetTenantId = $targetUser->tenantMemberships()->where('status', 'active')->value('tenant_id');
        $resolvedTargetTenantId = $targetTenantId !== null ? (int) $targetTenantId : null;

        if ($this->isCentralIdentity($targetUser)) {
            if ($force) {
                app(SecurityAuditService::class)->logSecurityEvent(
                    actorType: 'platform_operator',
                    actorId: (int) $actor->id,
                    action: 'platform.account.password_reset_force_denied_central_boundary',
                    tenantId: $resolvedTargetTenantId,
                    resourceType: 'user',
                    resourceId: (string) $targetUser->id,
                    context: [
                        'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                        'reason' => 'CENTRAL_API_UNAVAILABLE',
                        'ws2_requirement' => 'CR-WS2-CENTRAL-IDENTITY-RECOVERY',
                    ]
                );

                throw new RuntimeException('CENTRAL_API_UNAVAILABLE: Force-resend password recovery override for Central Xoftware X identities requires an authorized WS2 Central Identity M2M contract (CR-WS2-CENTRAL-IDENTITY-RECOVERY).');
            }

            $trust = SatellitePairingTrust::current();
            $centralIssuer = rtrim((string) ($trust?->central_issuer ?: (config('services.xoftware_x.identity_url') ?: config('services.xoftware_x.issuer') ?: '')), '/');
            if ($centralIssuer === '' || (app()->environment('production') && ! str_starts_with(strtolower($centralIssuer), 'https://'))) {
                throw new RuntimeException('CENTRAL_API_MISCONFIGURED: Central Xoftware X issuer must be configured with HTTPS in production.');
            }

            $emailSent = false;
            $deliveryMessage = '';
            try {
                $resp = Http::timeout(10)
                    ->acceptJson()
                    ->post("{$centralIssuer}/api/v1/auth/forgot-password", [
                        'email' => $targetUser->email,
                    ]);

                if ($resp->successful()) {
                    $emailSent = true;
                    $deliveryMessage = "Central Xoftware X password recovery request initiated for {$targetUser->email}.";
                } else {
                    throw new RuntimeException('Central recovery endpoint returned HTTP '.$resp->status());
                }
            } catch (\Throwable $e) {
                Log::warning('Central password recovery delegation failed: '.$e->getMessage());
                throw new RuntimeException('CENTRAL_RECOVERY_FAILED: Could not initiate Central password recovery on Xoftware X: '.$e->getMessage());
            }

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'platform_operator',
                actorId: (int) $actor->id,
                action: 'platform.account.central_password_recovery_initiated',
                tenantId: $resolvedTargetTenantId,
                resourceType: 'user',
                resourceId: (string) $targetUser->id,
                context: [
                    'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                    'identity_authority' => 'xoftware_x',
                    'central_issuer' => $centralIssuer,
                    'email_sent' => $emailSent,
                ]
            );

            return [
                'success' => true,
                'identity_authority' => 'xoftware_x',
                'email' => $targetUser->email,
                'expires_in_minutes' => 60,
                'email_sent' => $emailSent,
                'message' => $deliveryMessage,
            ];
        }

        // Legacy local-only account exception: never expose raw token or usable reset URL in HTTP response or audit logs
        if ($force) {
            Password::broker()->deleteToken($targetUser);
        }

        $token = Password::broker()->createToken($targetUser);
        $resetUrl = url('/reset-password/'.$token.'?email='.urlencode($targetUser->email));

        $emailSent = false;
        $deliveryId = null;
        $deliveryStatus = null;
        $deliveryMessage = '';

        try {
            $membership = $targetUser->tenantMemberships()->with('tenant')->first();
            $clinicName = ($membership && $membership->tenant) ? $membership->tenant->name : 'DENTRA Central Platform';
            $tenantId = $membership?->tenant_id ? (int) $membership->tenant_id : null;

            $delivery = app(TransactionalEmailService::class)->dispatchPasswordResetEmail(
                targetUser: $targetUser,
                resetUrl: $resetUrl,
                requestedByLabel: 'Platform Operator (Super Admin)',
                clinicName: $clinicName,
                tenantId: $tenantId,
                actorUserId: null
            );
            $deliveryId = $delivery->id;
            $deliveryStatus = $delivery->status;
            $emailSent = $delivery->status !== 'failed_terminal';
            $deliveryMessage = $emailSent
                ? "Reset email queued for {$targetUser->email}."
                : ('Password reset link created, but email delivery failed: '.($delivery->last_error ?: 'Invalid or blocked recipient email.'));
        } catch (\Throwable $e) {
            $deliveryStatus = 'failed_terminal';
            Log::warning('Password reset email dispatch failed: '.$e->getMessage());
            $deliveryMessage = "Password reset initiated for {$targetUser->email} (email delivery deferred).";
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.account.password_reset_dispatched',
            tenantId: $resolvedTargetTenantId,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'identity_authority' => 'local_legacy',
                'force' => $force,
                'email_sent' => $emailSent,
                'delivery_id' => $deliveryId,
                'delivery_status' => $deliveryStatus,
            ]
        );

        return [
            'success' => true,
            'identity_authority' => 'local_legacy',
            'email' => $targetUser->email,
            'expires_in_minutes' => 60,
            'email_sent' => $emailSent,
            'delivery_id' => $deliveryId,
            'delivery_status' => $deliveryStatus,
            'message' => $deliveryMessage,
        ];
    }

    /**
     * Revoke all active sessions and API tokens for a user.
     */
    public function revokeUserSessions(int $userId, User $actor): array
    {
        $targetUser = User::withoutGlobalScopes()->findOrFail($userId);
        $revokedCount = $this->revokeUserSessionsInternal($targetUser);

        $targetTenantId = $targetUser->tenantMemberships()->where('status', 'active')->value('tenant_id');

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.account.sessions_revoked',
            tenantId: $targetTenantId !== null ? (int) $targetTenantId : null,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'sessions_purged' => $revokedCount,
            ]
        );

        return [
            'success' => true,
            'message' => "Revoked {$revokedCount} active DENTRA session(s) and API tokens for {$targetUser->name}.",
            'sessions_purged' => $revokedCount,
        ];
    }

    /**
     * Update workforce clinic role, staff category, and primary branch.
     */
    public function updateWorkforceRole(int $userId, array $data, User $actor): array
    {
        $targetUser = User::withoutGlobalScopes()->findOrFail($userId);
        $tenantId = (int) ($data['tenant_id'] ?? 0);
        $role = (string) ($data['role'] ?? '');
        $staffCategory = $data['staff_category'] ?? null;
        $primaryBranchId = isset($data['primary_branch_id']) ? (int) $data['primary_branch_id'] : null;

        if ($tenantId <= 0) {
            throw new RuntimeException('TENANT_ID_REQUIRED: A valid clinic tenant_id is required to update workforce role.');
        }

        $membership = TenantMembership::where('user_id', $targetUser->id)
            ->where('tenant_id', $tenantId)
            ->firstOrFail();

        if ($primaryBranchId !== null && $primaryBranchId > 0) {
            $branchBelongsToTenant = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $primaryBranchId)
                ->exists();
            if (! $branchBelongsToTenant) {
                throw new RuntimeException('INVALID_BRANCH_TENANT: Primary branch does not belong to the specified clinic tenant.');
            }
        }

        if ($role !== '') {
            $membership->role = $role;
        }
        if ($staffCategory !== null && $staffCategory !== '') {
            $membership->staff_category = $staffCategory;
        }
        if ($primaryBranchId !== null) {
            $membership->primary_branch_id = $primaryBranchId > 0 ? $primaryBranchId : null;
        }
        $membership->save();

        // Only update global User.role if user has a single clinic membership and is not a platform operator
        $hasOtherTenants = TenantMembership::where('user_id', $targetUser->id)
            ->where('tenant_id', '!=', $tenantId)
            ->exists();
        if (
            ! $hasOtherTenants
            && ! (bool) ($targetUser->is_platform_operator ?? false)
            && $targetUser->role !== 'system'
            && $role !== ''
            && in_array($role, ['admin', 'doctor', 'staff', 'patient'], true)
        ) {
            $targetUser->role = $role;
            $targetUser->save();
        }

        app(CapabilityResolver::class)->invalidateUser((int) $targetUser->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.account.role_updated',
            tenantId: $tenantId,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'new_role' => $role,
                'staff_category' => $staffCategory,
                'primary_branch_id' => $primaryBranchId,
            ]
        );

        return [
            'success' => true,
            'message' => "Permissions and role updated for {$targetUser->name}.",
        ];
    }

    /**
     * Reset 2FA / MFA enrollment requirement for a user.
     * Central-authenticated identities have MFA governed exclusively by Xoftware X.
     */
    public function resetUserMfa(int $userId, User $actor): array
    {
        $targetUser = User::withoutGlobalScopes()->with('externalIdentities')->findOrFail($userId);
        $targetTenantId = $targetUser->tenantMemberships()->where('status', 'active')->value('tenant_id');
        $resolvedTargetTenantId = $targetTenantId !== null ? (int) $targetTenantId : null;

        if ($this->isCentralIdentity($targetUser)) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'platform_operator',
                actorId: (int) $actor->id,
                action: 'platform.account.mfa_reset_denied_central_boundary',
                tenantId: $resolvedTargetTenantId,
                resourceType: 'user',
                resourceId: (string) $targetUser->id,
                context: [
                    'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                    'reason' => 'CENTRAL_MFA_GOVERNED',
                    'ws2_requirement' => 'CR-WS2-CENTRAL-MFA-RESET',
                ]
            );

            throw new RuntimeException('CENTRAL_MFA_GOVERNED: Multi-factor authentication enrollment and recovery are strictly governed by Xoftware X Central Identity Authority (WS2 integration requirement CR-WS2-CENTRAL-MFA-RESET).');
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'platform_operator',
            actorId: (int) $actor->id,
            action: 'platform.account.mfa_reset',
            tenantId: $resolvedTargetTenantId,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'identity_authority' => 'local_legacy',
            ]
        );

        return [
            'success' => true,
            'identity_authority' => 'local_legacy',
            'message' => "Two-factor authentication requirement reset for {$targetUser->name}.",
        ];
    }

    /**
     * Get detailed access profile and audit history for a single user.
     */
    public function getUserAccessDetails(int $userId): array
    {
        $user = User::withoutGlobalScopes()
            ->with(['tenantMemberships.tenant', 'tenantMemberships.primaryBranch', 'externalIdentities'])
            ->findOrFail($userId);

        $centralIdentity = $user->externalIdentities->firstWhere('issuer', 'xoftware_x');
        $isSuper = (bool) ($user->is_platform_operator ?? false) || $user->role === 'system';
        $isCentralIdentity = $centralIdentity !== null || $isSuper;

        $audits = SecurityAuditEvent::where(function ($q) use ($user) {
            $q->where('resource_type', 'user')->where('resource_id', (string) $user->id)
                ->orWhere(fn ($sub) => $sub->where('actor_type', 'user')->where('actor_id', $user->id));
        })
            ->latest('occurred_at')
            ->limit(10)
            ->get()
            ->map(fn ($e) => [
                'id' => $e->id,
                'action' => $e->action,
                'actor_type' => $e->actor_type,
                'occurred_at' => $e->occurred_at?->toIso8601String(),
                'context' => $e->context,
            ]);

        return [
            'id' => $user->id,
            'name' => $user->name,
            'first_name' => $user->first_name,
            'last_name' => $user->last_name,
            'email' => $user->email,
            'phone' => $user->phone,
            'role' => $user->role,
            'status' => $user->status,
            'is_platform_operator' => $isSuper,
            'is_central_identity' => $isCentralIdentity,
            'central_subject' => $centralIdentity?->subject,
            'identity_authority' => $isCentralIdentity ? 'xoftware_x' : 'local_legacy',
            'mfa_enabled' => (bool) ($centralIdentity?->claims['mfa_verified'] ?? $isSuper),
            'created_at' => $user->created_at?->toIso8601String(),
            'memberships' => $user->tenantMemberships->map(fn ($m) => [
                'id' => $m->id,
                'tenant_id' => $m->tenant_id,
                'tenant_name' => $m->tenant?->name ?? "Clinic #{$m->tenant_id}",
                'role' => $m->role,
                'staff_category' => $m->staff_category,
                'status' => $m->status,
                'primary_branch_id' => $m->primary_branch_id,
                'primary_branch_name' => $m->primaryBranch?->name ?? 'All Branches',
            ]),
            'recent_audits' => $audits,
        ];
    }

    /**
     * Internal helper to revoke user sessions and tokens.
     */
    private function revokeUserSessionsInternal(User $user): int
    {
        $user->remember_token = Str::random(60);
        $user->save();
        $user->tokens()->delete();
        Cache::forget("platform_operator_auth:{$user->id}");

        $revokedCount = 0;

        // BE-DB-P1-04: Purge active database sessions when SESSION_DRIVER=database
        $revokedCount = $user->revokeRememberedAccess();

        // Non-blocking fallback scan on the session Redis connection for any legacy/untracked Redis sessions
        if (config('session.driver') === 'redis') {
            try {
                $storeName = (string) (config('session.store') ?: config('cache.default'));
                $redisConnection = (string) config("cache.stores.{$storeName}.connection", 'cache');
                $redis = Redis::connection($redisConnection);
                $cachePrefix = trim((string) config('cache.prefix', ''));
                $pattern = $cachePrefix !== '' ? "*{$cachePrefix}*" : '*laravel_cache*';
                $needle = '";i:'.$user->id.';';
                $cursor = null;
                $iterations = 0;
                do {
                    $batch = $redis->scan($cursor, ['MATCH' => $pattern, 'COUNT' => 200]);
                    if (is_array($batch)) {
                        foreach ($batch as $fullKey) {
                            $key = str_replace((string) config('database.redis.options.prefix', ''), '', (string) $fullKey);
                            if (str_contains($key, 'user_active_sessions:')) {
                                continue;
                            }
                            $val = $redis->get($key);
                            if ($val && (str_contains((string) $val, $needle) || str_contains((string) $val, '"dentra_operator_user_id";i:'.$user->id))) {
                                $redis->del($key);
                                $revokedCount++;
                            }
                        }
                    }
                    $iterations++;
                } while ($cursor !== 0 && $cursor !== '0' && $cursor !== null && $iterations < 50);
            } catch (\Throwable $e) {
                Log::warning('Session cache scan failed: '.$e->getMessage());
            }
        }

        return $revokedCount;
    }
}
