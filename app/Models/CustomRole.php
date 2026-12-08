<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Services\CapabilityResolverService;
use DomainException;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class CustomRole extends Model
{
    use HasFactory;

    public const STATUS_ACTIVE = 'active';

    public const STATUS_ARCHIVED = 'archived';

    protected $fillable = [
        'tenant_id',
        'name',
        'slug',
        'description',
        'permissions',
        'status',
        'created_by_user_id',
        'updated_by_user_id',
        'archived_at',
        'archived_by_user_id',
    ];

    protected $casts = [
        'permissions' => 'array',
        'archived_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saving(function (CustomRole $role): void {
            $name = trim((string) $role->name);
            if ($name === '') {
                throw new DomainException('CUSTOM_ROLE_NAME_REQUIRED: Custom role name is required.');
            }
            $role->name = $name;

            if (empty($role->slug)) {
                $role->slug = Str::slug($name) ?: ('role-'.Str::lower(Str::random(6)));
            }

            if (empty($role->status)) {
                $role->status = self::STATUS_ACTIVE;
            }

            $rawPermissions = is_array($role->permissions) ? $role->permissions : [];
            $clean = [];
            foreach ($rawPermissions as $perm) {
                if (! is_string($perm) || $perm === '') {
                    throw new DomainException('INVALID_CUSTOM_ROLE_PERMISSION: Non-string permission key rejected.');
                }
                if (! in_array($perm, CapabilityResolverService::CUSTOM_ROLE_DELEGABLE_CAPABILITIES, true)) {
                    throw new DomainException("PROTECTED_OR_INVALID_CAPABILITY: Permission '{$perm}' cannot be assigned to a custom role.");
                }
                $clean[] = $perm;
            }
            $role->permissions = array_values(array_unique($clean));
        });

        static::saved(function (CustomRole $role): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $role->tenant_id);
            }
        });

        static::deleted(function (CustomRole $role): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $role->tenant_id);
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by_user_id');
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(TenantMembership::class, 'custom_role_id');
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    public function hasPermission(string $capability): bool
    {
        return $this->isActive()
            && is_array($this->permissions)
            && in_array($capability, $this->permissions, true)
            && in_array($capability, CapabilityResolverService::CUSTOM_ROLE_DELEGABLE_CAPABILITIES, true);
    }
}
