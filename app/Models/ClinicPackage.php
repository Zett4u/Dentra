<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ClinicPackage extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'clinic_packages';

    protected $fillable = [
        'tenant_id',
        'package_name',
        'payment_type',
        'discount_percent',
        'contract_amount',
        'status',
        'created_by',
    ];

    protected $casts = [
        'discount_percent' => 'decimal:2',
        'contract_amount' => 'decimal:2',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function patientPackages(): HasMany
    {
        return $this->hasMany(PatientPackage::class, 'package_id');
    }

    public function hasActiveEnrollments(): bool
    {
        return $this->patientPackages()->exists();
    }

    public function isArchived(): bool
    {
        return $this->status === 'ARCHIVED';
    }
}

