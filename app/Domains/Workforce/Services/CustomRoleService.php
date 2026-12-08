<?php

namespace App\Domains\Workforce\Services;

use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\CustomRole;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class CustomRoleService
{
    public function __construct(
        private readonly SecurityAuditService $auditService,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Assert the caller holds active Clinic Owner (org_owner) standing and non-read-only subscription.
     */
    public function assertOwnerCanManageRoles(User $actor, int $tenantId): void
    {
        $membership = $actor->getActiveTenantMembership($tenantId);
        if (! $membership || $membership->role !== 'org_owner') {
            throw new AccessDeniedHttpException('OWNER_ONLY_CUSTOM_ROLE_GOVERNANCE: Only a Clinic Owner may create, edit, duplicate, archive, or restore custom roles.');
        }

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly() || ! $effectiveAccess->isOperational()) {
            throw new AccessDeniedHttpException('READ_ONLY_MODE: Custom role mutations are blocked while the clinic subscription is inactive or in read-only mode.');
        }
    }

    /**
     * Validate and normalize checklist permissions against the backend delegable catalog.
     * Rejects protected signing, prescribing, verification, and Owner governance keys.
     *
     * @param  array<int, mixed>  $permissions
     * @return array<int, string>
     */
    public function validateChecklistPermissions(array $permissions): array
    {
        $rejected = [];
        $clean = [];

        foreach ($permissions as $perm) {
            if (! is_string($perm) || $perm === '') {
                $rejected[] = is_scalar($perm) ? (string) $perm : 'invalid';

                continue;
            }
            if (! in_array($perm, CapabilityResolverService::CUSTOM_ROLE_DELEGABLE_CAPABILITIES, true)) {
                $rejected[] = $perm;

                continue;
            }
            $clean[] = $perm;
        }

        if (! empty($rejected)) {
            throw ValidationException::withMessages([
                'permissions' => [
                    'Protected or unrecognized permissions cannot be assigned to a custom role: '.implode(', ', array_values(array_unique($rejected))),
                ],
            ]);
        }

        return array_values(array_unique($clean));
    }

    public function create(User $actor, int $tenantId, array $data): CustomRole
    {
        $this->assertOwnerCanManageRoles($actor, $tenantId);

        $name = trim((string) ($data['name'] ?? ''));
        $description = isset($data['description']) ? trim((string) $data['description']) : null;
        $permissions = $this->validateChecklistPermissions($data['permissions'] ?? []);
        $slug = $this->assertUniqueRoleName($tenantId, $name);

        return DB::transaction(function () use ($actor, $tenantId, $name, $slug, $description, $permissions): CustomRole {
            $role = CustomRole::create([
                'tenant_id' => $tenantId,
                'name' => $name,
                'slug' => $slug,
                'description' => $description !== '' ? $description : null,
                'permissions' => $permissions,
                'status' => CustomRole::STATUS_ACTIVE,
                'created_by_user_id' => $actor->id,
                'updated_by_user_id' => $actor->id,
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'custom_role.created',
                tenantId: $tenantId,
                resourceType: 'custom_role',
                resourceId: (int) $role->id,
                context: [
                    'name' => $role->name,
                    'permissions' => $role->permissions,
                ]
            );

            return $role;
        });
    }

    public function update(User $actor, int $tenantId, CustomRole $role, array $data): CustomRole
    {
        $this->assertOwnerCanManageRoles($actor, $tenantId);
        $this->assertBelongsToTenant($role, $tenantId);

        $oldName = $role->name;
        $oldPerms = is_array($role->permissions) ? $role->permissions : [];

        $name = array_key_exists('name', $data) ? trim((string) $data['name']) : $role->name;
        $description = array_key_exists('description', $data)
            ? (trim((string) $data['description']) !== '' ? trim((string) $data['description']) : null)
            : $role->description;
        $permissions = array_key_exists('permissions', $data)
            ? $this->validateChecklistPermissions($data['permissions'])
            : $oldPerms;

        $slug = ($name !== $oldName) ? $this->assertUniqueRoleName($tenantId, $name, (int) $role->id) : $role->slug;

        return DB::transaction(function () use ($actor, $tenantId, $role, $name, $slug, $description, $permissions, $oldName, $oldPerms): CustomRole {
            $role->update([
                'name' => $name,
                'slug' => $slug,
                'description' => $description,
                'permissions' => $permissions,
                'updated_by_user_id' => $actor->id,
            ]);

            $added = array_values(array_diff($permissions, $oldPerms));
            $removed = array_values(array_diff($oldPerms, $permissions));

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'custom_role.updated',
                tenantId: $tenantId,
                resourceType: 'custom_role',
                resourceId: (int) $role->id,
                context: [
                    'old_name' => $oldName,
                    'new_name' => $name,
                    'added_permissions' => $added,
                    'removed_permissions' => $removed,
                ]
            );

            return $role->fresh();
        });
    }

    public function duplicate(User $actor, int $tenantId, CustomRole $sourceRole): CustomRole
    {
        $this->assertOwnerCanManageRoles($actor, $tenantId);
        $this->assertBelongsToTenant($sourceRole, $tenantId);

        $baseName = Str::limit($sourceRole->name, 65, '');
        $candidate = "{$baseName} Copy";
        $suffix = 2;
        while ($this->nameExistsInTenant($tenantId, $candidate)) {
            $candidate = Str::limit($sourceRole->name, 60, '')." Copy {$suffix}";
            $suffix++;
        }

        $permissions = $this->validateChecklistPermissions($sourceRole->permissions ?? []);
        $slug = $this->assertUniqueRoleName($tenantId, $candidate);

        return DB::transaction(function () use ($actor, $tenantId, $sourceRole, $candidate, $slug, $permissions): CustomRole {
            $copy = CustomRole::create([
                'tenant_id' => $tenantId,
                'name' => $candidate,
                'slug' => $slug,
                'description' => $sourceRole->description,
                'permissions' => $permissions,
                'status' => CustomRole::STATUS_ACTIVE,
                'created_by_user_id' => $actor->id,
                'updated_by_user_id' => $actor->id,
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'custom_role.duplicated',
                tenantId: $tenantId,
                resourceType: 'custom_role',
                resourceId: (int) $copy->id,
                context: [
                    'source_role_id' => (int) $sourceRole->id,
                    'name' => $copy->name,
                    'permissions' => $copy->permissions,
                ]
            );

            return $copy;
        });
    }

    public function archive(User $actor, int $tenantId, CustomRole $role): CustomRole
    {
        $this->assertOwnerCanManageRoles($actor, $tenantId);
        $this->assertBelongsToTenant($role, $tenantId);

        return DB::transaction(function () use ($actor, $tenantId, $role): CustomRole {
            $affectedMembers = TenantMembership::where('tenant_id', $tenantId)
                ->where('custom_role_id', $role->id)
                ->count();

            $role->update([
                'status' => CustomRole::STATUS_ARCHIVED,
                'archived_at' => now(),
                'archived_by_user_id' => $actor->id,
                'updated_by_user_id' => $actor->id,
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'custom_role.archived',
                tenantId: $tenantId,
                resourceType: 'custom_role',
                resourceId: (int) $role->id,
                context: [
                    'name' => $role->name,
                    'assigned_members_count' => $affectedMembers,
                ]
            );

            return $role->fresh();
        });
    }

    public function restore(User $actor, int $tenantId, CustomRole $role): CustomRole
    {
        $this->assertOwnerCanManageRoles($actor, $tenantId);
        $this->assertBelongsToTenant($role, $tenantId);

        return DB::transaction(function () use ($actor, $tenantId, $role): CustomRole {
            $role->update([
                'status' => CustomRole::STATUS_ACTIVE,
                'archived_at' => null,
                'archived_by_user_id' => null,
                'updated_by_user_id' => $actor->id,
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'custom_role.restored',
                tenantId: $tenantId,
                resourceType: 'custom_role',
                resourceId: (int) $role->id,
                context: ['name' => $role->name]
            );

            return $role->fresh();
        });
    }

    private function assertBelongsToTenant(CustomRole $role, int $tenantId): void
    {
        if ((int) $role->tenant_id !== $tenantId) {
            abort(404, 'CUSTOM_ROLE_NOT_FOUND');
        }
    }

    private function assertUniqueRoleName(int $tenantId, string $name, ?int $ignoreId = null): string
    {
        $slug = Str::slug($name) ?: ('role-'.Str::lower(Str::random(6)));
        if ($this->nameExistsInTenant($tenantId, $name, $slug, $ignoreId)) {
            throw ValidationException::withMessages([
                'name' => ["A custom role named '{$name}' already exists in this clinic."],
            ]);
        }

        return $slug;
    }

    private function nameExistsInTenant(int $tenantId, string $name, ?string $slug = null, ?int $ignoreId = null): bool
    {
        $resolvedSlug = $slug ?: Str::slug($name);

        return CustomRole::where('tenant_id', $tenantId)
            ->when($ignoreId !== null, fn ($q) => $q->where('id', '!=', $ignoreId))
            ->where(function ($q) use ($name, $resolvedSlug): void {
                $q->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
                    ->orWhere('slug', $resolvedSlug);
            })
            ->exists();
    }
}
