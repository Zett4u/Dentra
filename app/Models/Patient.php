<?php

namespace App\Models;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Privacy\Services\DataRetentionService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Traits\BelongsToTenant;
use DomainException;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Eloquent\SoftDeletes;

class Patient extends Model
{
    use BelongsToTenant, HasFactory, SoftDeletes;

    protected $fillable = [
        'tenant_id',
        'user_id',
        'chart_number',
        'first_name',
        'middle_name',
        'last_name',
        'suffix',
        'email_ciphertext',
        'email_lookup_hmac',
        'phone_ciphertext',
        'phone_lookup_hmac',
        'address',
        'dob',
        'birth_year',
        'gender',
        'occupation',
        'emergency_contact_name',
        'emergency_contact_phone_ciphertext',
        'intake_source',
        'allergies_ciphertext',
        'medical_alerts_ciphertext',
        'medical_alerts_updated_by_user_id',
        'medical_alerts_updated_at',
        'status',
    ];

    protected $hidden = [
        'email_ciphertext',
        'phone_ciphertext',
        'emergency_contact_phone_ciphertext',
        'allergies_ciphertext',
        'medical_alerts_ciphertext',
        'email_lookup_hmac',
        'phone_lookup_hmac',
    ];

    protected $casts = [
        'dob' => 'date',
        'birth_year' => 'integer',
        'medical_alerts_updated_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::updating(function (Patient $patient) {
            // Invariant I-6: Chart number is immutable after assignment
            if ($patient->isDirty('chart_number')) {
                throw new DomainException('CHART_NUMBER_IMMUTABLE');
            }

            // Invariant I-7: tenant_id on patients is immutable
            if ($patient->isDirty('tenant_id')) {
                throw new DomainException('TENANT_ID_IMMUTABLE');
            }
        });

        static::deleting(function (Patient $patient) {
            $retentionService = new DataRetentionService;
            $candidates = [($patient->created_at ?? now())->copy()->utc()];
            if ($patient->exists) {
                $pid = (int) $patient->id;
                if (Schema::hasTable('patient_visits')) {
                    $latestVisit = DB::table('patient_visits')->where('patient_id', $pid)->max(DB::raw('COALESCE(completed_at, started_at, updated_at)'));
                    if ($latestVisit) {
                        $candidates[] = Carbon::parse($latestVisit, 'UTC')->utc();
                    }
                }
                if (Schema::hasTable('clinical_notes')) {
                    $latestNote = DB::table('clinical_notes')->where('patient_id', $pid)->max('updated_at');
                    if ($latestNote) {
                        $candidates[] = Carbon::parse($latestNote, 'UTC')->utc();
                    }
                }
                if (Schema::hasTable('invoices')) {
                    $latestInv = DB::table('invoices')->where('patient_id', $pid)->max(DB::raw('COALESCE(finalized_at, updated_at, created_at)'));
                    if ($latestInv) {
                        $candidates[] = Carbon::parse($latestInv, 'UTC')->utc();
                    }
                }
            }
            usort($candidates, fn (Carbon $a, Carbon $b) => $b->getTimestamp() <=> $a->getTimestamp());
            $result = $retentionService->evaluatePatientErasure($candidates[0]);

            if (! $result['can_erase']) {
                throw new DomainException($result['reason']);
            }
        });

        static::saved(function (Patient $patient): void {
            if (app()->bound(CapabilityResolver::class)) {
                $resolver = app(CapabilityResolver::class);
                if (! empty($patient->user_id)) {
                    $resolver->invalidateUser((int) $patient->user_id);
                }
                $originalUserId = $patient->getOriginal('user_id');
                if (! empty($originalUserId) && (int) $originalUserId !== (int) $patient->user_id) {
                    $resolver->invalidateUser((int) $originalUserId);
                }
            }
        });

        static::deleted(function (Patient $patient): void {
            if (app()->bound(CapabilityResolver::class)) {
                $resolver = app(CapabilityResolver::class);
                if (! empty($patient->user_id)) {
                    $resolver->invalidateUser((int) $patient->user_id);
                }
            }
        });
    }

    public const MIN_BIRTH_YEAR = 1900;

    public function effectiveBirthYear(): ?int
    {
        if ($this->birth_year !== null) {
            return (int) $this->birth_year;
        }

        return $this->dob ? (int) $this->dob->year : null;
    }

    public function estimatedAge(): ?int
    {
        $year = $this->effectiveBirthYear();

        return $year !== null ? max(0, (int) now()->year - $year) : null;
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function branchAssignments(): HasMany
    {
        return $this->hasMany(PatientBranchAssignment::class, 'patient_id');
    }

    public function branches(): BelongsToMany
    {
        return $this->belongsToMany(Branch::class, 'patient_branch_assignments', 'patient_id', 'branch_id')
            ->withPivot(['assignment_type', 'assigned_at', 'assigned_by_user_id', 'notes']);
    }

    public function primaryBranchAssignment(): HasOne
    {
        return $this->hasOne(PatientBranchAssignment::class, 'patient_id')
            ->where('assignment_type', 'primary');
    }

    public function householdMemberships(): HasMany
    {
        return $this->hasMany(HouseholdMember::class, 'patient_id');
    }

    public function households(): BelongsToMany
    {
        return $this->belongsToMany(Household::class, 'household_members', 'patient_id', 'household_id')
            ->withPivot(['relationship_type', 'joined_at', 'added_by_user_id']);
    }

    public function portalInvitations(): HasMany
    {
        return $this->hasMany(PatientPortalInvitation::class, 'patient_id');
    }

    public function delegations(): HasMany
    {
        return $this->hasMany(PatientPortalDelegation::class, 'dependent_patient_id');
    }

    public function primaryContactForHouseholds(): HasMany
    {
        return $this->hasMany(Household::class, 'primary_contact_patient_id');
    }

    public function guarantorForHouseholds(): HasMany
    {
        return $this->hasMany(Household::class, 'billing_guarantor_patient_id');
    }

    public function appointments(): HasMany
    {
        return $this->hasMany(Appointment::class);
    }

    public function walkInIntakes(): HasMany
    {
        return $this->hasMany(WalkInIntake::class);
    }

    public function visits(): HasMany
    {
        return $this->hasMany(PatientVisit::class, 'patient_id');
    }

    public function latestVisit(): HasOne
    {
        return $this->hasOne(PatientVisit::class, 'patient_id')->latestOfMany('id');
    }

    public function toothRecords(): HasMany
    {
        return $this->hasMany(PatientToothRecord::class, 'patient_id');
    }

    public function treatmentLedgers(): HasMany
    {
        return $this->hasMany(VisitTreatmentLedger::class, 'patient_id');
    }

    public function invoices(): HasMany
    {
        return $this->hasMany(Invoice::class, 'patient_id');
    }

    public function doctorAssignments(): HasMany
    {
        return $this->hasMany(PatientDoctorAssignment::class, 'patient_id')->orderByDesc('id');
    }

    public function activeDoctorAssignment(): HasOne
    {
        return $this->hasOne(PatientDoctorAssignment::class, 'patient_id')
            ->where('is_active', true)
            ->latestOfMany('id');
    }

    public function releaseLogs(): HasMany
    {
        return $this->hasMany(PatientReleaseLog::class, 'patient_id')->orderByDesc('id');
    }

    public function packages(): HasMany
    {
        return $this->hasMany(PatientPackage::class, 'patient_id')->orderByDesc('id');
    }

    public function activePackage(): HasOne
    {
        return $this->hasOne(PatientPackage::class, 'patient_id')
            ->where('status', 'ACTIVE')
            ->latestOfMany('id');
    }

    public function attachments(): HasMany
    {
        return $this->hasMany(VisitAttachment::class, 'patient_id')->orderByDesc('id');
    }

    public function availabilityInvitations(): HasMany
    {
        return $this->hasMany(PatientAvailabilityInvitation::class, 'patient_id')->orderByDesc('id');
    }

    public function latestAvailabilityInvitation(): HasOne
    {
        return $this->hasOne(PatientAvailabilityInvitation::class, 'patient_id')->latestOfMany('id');
    }

    public function medicalAlertsUpdatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'medical_alerts_updated_by_user_id');
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }

    public function isArchived(): bool
    {
        return $this->status === 'archived';
    }

    public function isDeceased(): bool
    {
        return $this->status === 'deceased';
    }

    public function getFullNameAttribute(): string
    {
        return implode(' ', array_filter([$this->first_name, $this->middle_name, $this->last_name, $this->suffix], fn ($part) => ! empty(trim((string) $part))));
    }

    public function getNameAttribute(): string
    {
        return $this->getFullNameAttribute();
    }

    public function getPhoneAttribute(): ?string
    {
        if (empty($this->phone_ciphertext)) {
            return null;
        }

        return app(PatientCryptoService::class)->decryptPhone($this->phone_ciphertext);
    }

    public function getEmailAttribute(): ?string
    {
        if (empty($this->email_ciphertext)) {
            return null;
        }

        return app(PatientCryptoService::class)->decryptEmail($this->email_ciphertext);
    }
}
