<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Services\Crypto\CryptoService;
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

            $userData = [
                'id' => $u->id,
                'name' => $u->name,
                'first_name' => $u->first_name,
                'last_name' => $u->last_name,
                'email' => $u->email,
                'status' => $u->status,
                'role' => $u->role,
                'is_platform_operator' => $isSuper,
                'mfa_enabled' => (bool) ($u->externalIdentities->first()?->claims['mfa_verified'] ?? false),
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
}
