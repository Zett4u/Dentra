<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Branch extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'tenant_id',
        'name',
        'slug',
        'status',
        'operations_mode',
        'address',
        'phone',
        'reply_to_email',
        'operating_hours',
    ];

    protected $casts = [
        'operating_hours' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (Branch $branch): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $branch->tenant_id);
            }
        });

        static::deleted(function (Branch $branch): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $branch->tenant_id);
            }
        });
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(BranchMembership::class);
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'branch_memberships')
            ->withPivot(['role', 'status'])
            ->withTimestamps();
    }

    public function patientAssignments(): HasMany
    {
        return $this->hasMany(PatientBranchAssignment::class);
    }

    public function getTimezone(): string
    {
        return $this->timezone ?? 'Asia/Manila';
    }

    public function patients(): BelongsToMany
    {
        return $this->belongsToMany(Patient::class, 'patient_branch_assignments', 'branch_id', 'patient_id')
            ->withPivot(['assignment_type', 'assigned_at', 'assigned_by_user_id', 'notes']);
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }
}
