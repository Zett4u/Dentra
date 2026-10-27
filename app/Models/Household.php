<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Household extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'tenant_id',
        'name',
        'primary_contact_patient_id',
        'billing_guarantor_patient_id',
    ];

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function primaryContact(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'primary_contact_patient_id');
    }

    public function billingGuarantor(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'billing_guarantor_patient_id');
    }

    public function members(): HasMany
    {
        return $this->hasMany(HouseholdMember::class, 'household_id');
    }

    public function patients(): BelongsToMany
    {
        return $this->belongsToMany(Patient::class, 'household_members', 'household_id', 'patient_id')
            ->withPivot(['relationship_type', 'joined_at', 'added_by_user_id']);
    }
}
