<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Tenant extends Model
{
    use HasFactory;

    protected $fillable = [
        'name',
        'slug',
        'status',
        'custom_domain',
        'timezone',
        'currency',
        'reply_to_email',
        'default_clinical_chart',
        'operations_mode',
        'clinical_preferences',
        'xoftware_org_id',
    ];

    protected $casts = [
        'clinical_preferences' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (Tenant $tenant): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $tenant->id);
            }
        });

        static::deleted(function (Tenant $tenant): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $tenant->id);
            }
        });
    }

    public function branches(): HasMany
    {
        return $this->hasMany(Branch::class);
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(TenantMembership::class);
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'tenant_memberships')
            ->withPivot(['role', 'status', 'joined_at'])
            ->withTimestamps();
    }

    public function subscription(): HasOne
    {
        return $this->hasOne(TenantSubscription::class);
    }

    public function dataExports(): HasMany
    {
        return $this->hasMany(DataExport::class);
    }

    public function patients(): HasMany
    {
        return $this->hasMany(Patient::class);
    }

    public function households(): HasMany
    {
        return $this->hasMany(Household::class);
    }

    public function chartSequence(): HasOne
    {
        return $this->hasOne(TenantChartSequence::class, 'tenant_id');
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }

    public function isClosed(): bool
    {
        return $this->status === 'closed';
    }

    /**
     * Resolve uploaded clinic branding logo URL from clinical preferences.
     */
    public function getLogoUrlAttribute(): ?string
    {
        $prefs = $this->clinical_preferences;
        if (is_array($prefs) && ! empty($prefs['logo_url'])) {
            return (string) $prefs['logo_url'];
        }

        return null;
    }
}
