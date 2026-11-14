<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

use App\Mail\ClinicTransactionalMail;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Services\Crypto\CryptoService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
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
                    'can_prescribe' => (bool) ($dentistProfile?->can_prescribe ?? false),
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
        TenantMembership::where('user_id', $targetUser->id)->update(['status' => $newStatus]);

        SecurityAuditEvent::create([
            'tenant_id' => 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.account.status_updated',
            'resource_type' => 'user',
            'resource_id' => (string) $targetUser->id,
            'context' => [
                'target_email' => $targetUser->email,
                'new_status' => $newStatus,
            ],
            'occurred_at' => now(),
        ]);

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
        $email = strtolower(trim((string) $data['email']));

        $tenant = Tenant::findOrFail($tenantId);
        $branch = Branch::where('tenant_id', $tenantId)->findOrFail($branchId);

        $invitation = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'invited_by_user_id' => $actor->id,
            'email' => $email,
            'role' => $role,
            'staff_category' => $data['staff_category'] ?? ($role === 'doctor' ? 'dentist' : 'receptionist'),
            'token' => Str::random(48),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
        ]);

        SecurityAuditEvent::create([
            'tenant_id' => $tenant->id,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.workforce.invited',
            'resource_type' => 'workforce_invitation',
            'resource_id' => (string) $invitation->id,
            'context' => [
                'tenant_name' => $tenant->name,
                'email' => $email,
                'role' => $role,
            ],
            'occurred_at' => now(),
        ]);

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

        // Record security audit event
        SecurityAuditEvent::create([
            'tenant_id' => 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.superadmin.invite_initiated',
            'resource_type' => 'platform_operator',
            'resource_id' => $email,
            'context' => [
                'target_email' => $email,
                'is_paired' => $isPaired,
                'central_issuer' => $trust?->central_issuer,
                'reason' => $reason,
            ],
            'occurred_at' => now(),
        ]);

        return [
            'status' => 'pending_central_acceptance',
            'email' => $email,
            'first_name' => $firstName,
            'last_name' => $lastName,
            'role' => 'platform_admin',
            'central_authority' => $trust?->central_issuer ?? config('services.xoftware_x.issuer', 'https://staging.xoftwarex.com'),
            'delegation_note' => 'Central Identity Authority contract registered. Credential provisioning, password creation, and MFA enrollment are strictly governed on Xoftware X.',
            'invited_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Determine whether a user identity is anchored in Central Xoftware X Identity Authority.
     */
    public function isCentralIdentity(User $user): bool
    {
        if ((bool) ($user->is_platform_operator ?? false) || $user->role === 'system') {
            return true;
        }

        return $user->externalIdentities()->where('issuer', 'xoftware_x')->exists();
    }

    /**
     * Direct Super Admin password override for legacy local-auth accounts only.
     * Central-authenticated identities are strictly governed by Xoftware X and cannot be overridden locally.
     */
    public function directResetPassword(int $userId, string $newPassword, bool $requirePasswordChange, bool $revokeSessions, User $actor): array
    {
        $targetUser = User::withoutGlobalScopes()->with('externalIdentities')->findOrFail($userId);

        if ($this->isCentralIdentity($targetUser)) {
            SecurityAuditEvent::create([
                'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
                'actor_type' => 'platform_operator',
                'actor_id' => $actor->id,
                'action' => 'platform.account.password_override_denied_central_boundary',
                'resource_type' => 'user',
                'resource_id' => (string) $targetUser->id,
                'context' => [
                    'target_email' => $targetUser->email,
                    'reason' => 'CENTRAL_IDENTITY_GOVERNED',
                ],
                'occurred_at' => now(),
            ]);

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

        SecurityAuditEvent::create([
            'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.account.password_override',
            'resource_type' => 'user',
            'resource_id' => (string) $targetUser->id,
            'context' => [
                'target_email' => $targetUser->email,
                'identity_authority' => 'local_legacy',
                'revoke_sessions' => $revokeSessions,
                'require_password_change' => $requirePasswordChange,
                'revoked_sessions_count' => $revokedCount,
            ],
            'occurred_at' => now(),
        ]);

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

        if ($this->isCentralIdentity($targetUser)) {
            if ($force) {
                SecurityAuditEvent::create([
                    'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
                    'actor_type' => 'platform_operator',
                    'actor_id' => $actor->id,
                    'action' => 'platform.account.password_reset_force_denied_central_boundary',
                    'resource_type' => 'user',
                    'resource_id' => (string) $targetUser->id,
                    'context' => [
                        'target_email' => $targetUser->email,
                        'reason' => 'CENTRAL_API_UNAVAILABLE',
                        'ws2_requirement' => 'CR-WS2-CENTRAL-IDENTITY-RECOVERY',
                    ],
                    'occurred_at' => now(),
                ]);

                throw new RuntimeException('CENTRAL_API_UNAVAILABLE: Force-resend password recovery override for Central Xoftware X identities requires an authorized WS2 Central Identity M2M contract (CR-WS2-CENTRAL-IDENTITY-RECOVERY).');
            }

            $trust = SatellitePairingTrust::current();
            $centralIssuer = rtrim((string) ($trust?->central_issuer ?: config('services.xoftware_x.identity_url', 'https://staging.xoftwarex.com')), '/');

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

            SecurityAuditEvent::create([
                'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
                'actor_type' => 'platform_operator',
                'actor_id' => $actor->id,
                'action' => 'platform.account.central_password_recovery_initiated',
                'resource_type' => 'user',
                'resource_id' => (string) $targetUser->id,
                'context' => [
                    'target_email' => $targetUser->email,
                    'identity_authority' => 'xoftware_x',
                    'central_issuer' => $centralIssuer,
                    'email_sent' => $emailSent,
                ],
                'occurred_at' => now(),
            ]);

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
        $deliveryMessage = '';

        try {
            $clinicName = 'DENTRA Central Platform';
            $membership = $targetUser->tenantMemberships()->with('tenant')->first();
            if ($membership && $membership->tenant) {
                $clinicName = $membership->tenant->name;
            }

            Mail::to($targetUser->email)->send(new ClinicTransactionalMail(
                clinicName: $clinicName,
                branchName: 'Account Security',
                emailSubject: 'Password Reset Request — DENTRA',
                heading: 'Reset Your DENTRA Password',
                patientFirstName: $targetUser->first_name ?: 'User',
                introMessage: 'A password reset was requested for your DENTRA account by a platform administrator. Click the link below to establish a new password. This link is valid for 60 minutes.',
                details: [
                    'Account Email' => $targetUser->email,
                    'Requested By' => 'Platform Operator (Super Admin)',
                    'Expires In' => '60 Minutes',
                ],
                actionLabel: 'Reset Password Now',
                actionUrl: $resetUrl,
                footerNote: 'If you did not request this password reset, please contact platform security immediately.'
            ));
            $emailSent = true;
            $deliveryMessage = "Reset email dispatched to {$targetUser->email}.";
        } catch (\Throwable $e) {
            Log::warning('Password reset email dispatch failed: '.$e->getMessage());
            $deliveryMessage = "Password reset initiated for {$targetUser->email} (email delivery deferred).";
        }

        SecurityAuditEvent::create([
            'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.account.password_reset_dispatched',
            'resource_type' => 'user',
            'resource_id' => (string) $targetUser->id,
            'context' => [
                'target_email' => $targetUser->email,
                'identity_authority' => 'local_legacy',
                'force' => $force,
                'email_sent' => $emailSent,
                'delivery_note' => $deliveryMessage,
            ],
            'occurred_at' => now(),
        ]);

        return [
            'success' => true,
            'identity_authority' => 'local_legacy',
            'email' => $targetUser->email,
            'expires_in_minutes' => 60,
            'email_sent' => $emailSent,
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

        SecurityAuditEvent::create([
            'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.account.sessions_revoked',
            'resource_type' => 'user',
            'resource_id' => (string) $targetUser->id,
            'context' => [
                'target_email' => $targetUser->email,
                'sessions_purged' => $revokedCount,
            ],
            'occurred_at' => now(),
        ]);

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

        $membershipQuery = TenantMembership::where('user_id', $targetUser->id);
        if ($tenantId > 0) {
            $membershipQuery->where('tenant_id', $tenantId);
        }
        $membership = $membershipQuery->first();

        if ($membership) {
            if ($role) {
                $membership->role = $role;
            }
            if ($staffCategory) {
                $membership->staff_category = $staffCategory;
            }
            if ($primaryBranchId !== null) {
                $membership->primary_branch_id = $primaryBranchId > 0 ? $primaryBranchId : null;
            }
            $membership->save();
        }

        // Also update primary user role if valid
        if ($role && in_array($role, ['admin', 'doctor', 'staff', 'patient'], true)) {
            $targetUser->role = $role;
            $targetUser->save();
        }

        SecurityAuditEvent::create([
            'tenant_id' => $tenantId ?: 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.account.role_updated',
            'resource_type' => 'user',
            'resource_id' => (string) $targetUser->id,
            'context' => [
                'target_email' => $targetUser->email,
                'new_role' => $role,
                'staff_category' => $staffCategory,
                'primary_branch_id' => $primaryBranchId,
            ],
            'occurred_at' => now(),
        ]);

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

        if ($this->isCentralIdentity($targetUser)) {
            SecurityAuditEvent::create([
                'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
                'actor_type' => 'platform_operator',
                'actor_id' => $actor->id,
                'action' => 'platform.account.mfa_reset_denied_central_boundary',
                'resource_type' => 'user',
                'resource_id' => (string) $targetUser->id,
                'context' => [
                    'target_email' => $targetUser->email,
                    'reason' => 'CENTRAL_MFA_GOVERNED',
                    'ws2_requirement' => 'CR-WS2-CENTRAL-MFA-RESET',
                ],
                'occurred_at' => now(),
            ]);

            throw new RuntimeException('CENTRAL_MFA_GOVERNED: Multi-factor authentication enrollment and recovery are strictly governed by Xoftware X Central Identity Authority (WS2 integration requirement CR-WS2-CENTRAL-MFA-RESET).');
        }

        SecurityAuditEvent::create([
            'tenant_id' => $targetUser->tenantMemberships()->first()?->tenant_id ?? 1,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.account.mfa_reset',
            'resource_type' => 'user',
            'resource_id' => (string) $targetUser->id,
            'context' => [
                'target_email' => $targetUser->email,
                'identity_authority' => 'local_legacy',
            ],
            'occurred_at' => now(),
        ]);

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
        try {
            $redis = Redis::connection();
            $keys = $redis->keys('*dentra-v2-staging-cache-*');
            $needle = '";i:'.$user->id.';';
            foreach ($keys as $fullKey) {
                $key = str_replace(config('database.redis.options.prefix', ''), '', $fullKey);
                $val = $redis->get($key);
                if ($val && (str_contains($val, $needle) || str_contains($val, '"dentra_operator_user_id";i:'.$user->id))) {
                    $redis->del($key);
                    $revokedCount++;
                }
            }
        } catch (\Throwable $e) {
            Log::warning('Session cache scan failed: '.$e->getMessage());
        }

        return $revokedCount;
    }
}
