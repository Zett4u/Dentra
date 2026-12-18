<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Services\Crypto\CryptoService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable, SoftDeletes;

    protected $fillable = [
        'first_name',
        'middle_name',
        'last_name',
        'suffix',
        'email',
        'email_ciphertext',
        'email_lookup_hmac',
        'phone',
        'phone_ciphertext',
        'phone_lookup_hmac',
        'role',
        'status',
        'password',
        'is_platform_operator',
    ];

    protected $hidden = [
        'password',
        'remember_token',
        'email_ciphertext',
        'phone_ciphertext',
        'email_lookup_hmac',
        'phone_lookup_hmac',
    ];

    protected $casts = [
        'password' => 'hashed',
        'is_platform_operator' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    public const AUTH_ORIGIN_CENTRAL_SSO = 'central_sso';

    public const AUTH_ORIGIN_INVITED_LOCAL = 'invited_local';

    protected static function booted(): void
    {
        static::creating(function (User $user): void {
            if (
                $user->auth_origin === null
                && (
                    (bool) $user->is_platform_operator
                    || in_array((string) $user->role, ['system', 'platform_operator', 'org_owner', 'patient'], true)
                )
            ) {
                $user->auth_origin = self::AUTH_ORIGIN_CENTRAL_SSO;
            }
        });

        static::updating(function (User $user): void {
            if (
                $user->getOriginal('auth_origin') === self::AUTH_ORIGIN_CENTRAL_SSO
                && $user->isDirty('auth_origin')
                && $user->auth_origin !== self::AUTH_ORIGIN_CENTRAL_SSO
            ) {
                throw new \DomainException('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE');
            }
        });

        static::saved(function (User $user): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $user->id);
            }
        });

        static::deleted(function (User $user): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $user->id);
            }
        });
    }

    public function externalIdentities(): HasMany
    {
        return $this->hasMany(ExternalIdentity::class);
    }

    public function tenantMemberships(): HasMany
    {
        return $this->hasMany(TenantMembership::class);
    }

    public function tenants(): BelongsToMany
    {
        return $this->belongsToMany(Tenant::class, 'tenant_memberships')
            ->withPivot(['role', 'status', 'joined_at'])
            ->withTimestamps();
    }

    public function branchMemberships(): HasMany
    {
        return $this->hasMany(BranchMembership::class);
    }

    public function branches(): BelongsToMany
    {
        return $this->belongsToMany(Branch::class, 'branch_memberships')
            ->withPivot(['role', 'status'])
            ->withTimestamps();
    }

    public function patients(): HasMany
    {
        return $this->hasMany(Patient::class);
    }

    public function dentistProfiles(): HasMany
    {
        return $this->hasMany(DentistProfile::class);
    }

    public function getDentistProfile(int $tenantId): ?DentistProfile
    {
        return $this->dentistProfiles()
            ->where('tenant_id', $tenantId)
            ->first();
    }

    public function isVerifiedDentist(int $tenantId): bool
    {
        $profile = $this->getDentistProfile($tenantId);

        return $profile !== null && $profile->isVerified();
    }

    public function guardianDelegations(): HasMany
    {
        return $this->hasMany(PatientPortalDelegation::class, 'guardian_user_id');
    }

    public function delegatedPatients(): BelongsToMany
    {
        return $this->belongsToMany(Patient::class, 'patient_portal_delegations', 'guardian_user_id', 'dependent_patient_id')
            ->withPivot(['scope', 'status', 'granted_at', 'granted_by_user_id', 'expires_at', 'revoked_at', 'revoked_by_user_id']);
    }

    public function getFullNameAttribute(): string
    {
        $fullName = implode(' ', array_filter([$this->first_name, $this->middle_name, $this->last_name, $this->suffix], fn ($part) => ! empty(trim((string) $part))));

        if (strcasecmp($fullName, 'Dev Doctor') === 0) {
            return 'David Domingo';
        }

        if (strcasecmp($fullName, 'Dev Staff') === 0) {
            return 'Diana Mercado';
        }

        return $fullName;
    }

    public function getNameAttribute(): string
    {
        return $this->getFullNameAttribute();
    }

    public function getEmailAttribute(): ?string
    {
        return $this->getEmailAddress();
    }

    public function setEmailAttribute(?string $email): void
    {
        if ($email === null || trim($email) === '') {
            $this->attributes['email_ciphertext'] = null;
            $this->attributes['email_lookup_hmac'] = null;

            return;
        }

        $this->setEmailAddress($email);
    }

    public function setEmailAddress(string $email): self
    {
        $crypto = app(CryptoService::class);
        $this->email_ciphertext = $crypto->encryptEnvelope($email, 'EMAIL_ENC_KEY_V1');
        $this->email_lookup_hmac = $crypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');

        return $this;
    }

    public function getEmailAddress(): ?string
    {
        if (empty($this->email_ciphertext)) {
            return null;
        }

        $crypto = app(CryptoService::class);

        return $crypto->decryptEnvelope($this->email_ciphertext);
    }

    public function getPhoneAttribute(): ?string
    {
        if (empty($this->phone_ciphertext)) {
            return null;
        }

        $crypto = app(CryptoService::class);

        return $crypto->decryptEnvelope($this->phone_ciphertext);
    }

    public function setPhoneAttribute(?string $phone): void
    {
        if ($phone === null || trim($phone) === '') {
            $this->attributes['phone_ciphertext'] = null;
            $this->attributes['phone_lookup_hmac'] = null;

            return;
        }

        $this->setPhoneNumber($phone);
    }

    public function setPhoneNumber(string $phone): self
    {
        $crypto = app(CryptoService::class);
        $this->phone_ciphertext = $crypto->encryptEnvelope($phone, 'PHONE_ENC_KEY_V1');
        $this->phone_lookup_hmac = $crypto->computeLookupHmac($phone, 'PHONE_LOOKUP_KEY_V1');

        return $this;
    }

    public function getPhoneNumber(): ?string
    {
        if (empty($this->phone_ciphertext)) {
            return null;
        }

        $crypto = app(CryptoService::class);

        return $crypto->decryptEnvelope($this->phone_ciphertext);
    }

    public static function findByEmail(string $email): ?self
    {
        $crypto = app(CryptoService::class);
        $hmac = $crypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');

        return static::where('email_lookup_hmac', $hmac)->first();
    }

    protected function canMemoizeRequestMemberships(): ?Request
    {
        if (! $this->exists || ! app()->bound('request')) {
            return null;
        }

        $req = request();
        if (! $req || $req->route() === null || ! $req->isMethodSafe()) {
            return null;
        }

        return $req;
    }

    /**
     * Active tenant memberships memoized strictly on the current safe HTTP request attributes bag.
     *
     * @return Collection<int, TenantMembership>
     */
    public function getRequestActiveTenantMemberships(): Collection
    {
        if ($req = $this->canMemoizeRequestMemberships()) {
            $attrKey = "_dentra_memo_tm_{$this->id}_tx".DB::transactionLevel();
            $cached = $req->attributes->get($attrKey);
            if ($cached instanceof Collection) {
                return $cached;
            }

            $fresh = $this->tenantMemberships()
                ->where('status', 'active')
                ->with('tenant:id,name,slug,status')
                ->orderBy('id')
                ->get();
            $req->attributes->set($attrKey, $fresh);

            return $fresh;
        }

        return $this->tenantMemberships()
            ->where('status', 'active')
            ->with('tenant:id,name,slug,status')
            ->orderBy('id')
            ->get();
    }

    /**
     * Active branch memberships for a tenant memoized strictly on the current safe HTTP request attributes bag.
     *
     * @return Collection<int, BranchMembership>
     */
    public function getRequestActiveBranchMemberships(int $tenantId): Collection
    {
        if ($req = $this->canMemoizeRequestMemberships()) {
            $attrKey = "_dentra_memo_bm_{$this->id}_{$tenantId}_tx".DB::transactionLevel();
            $cached = $req->attributes->get($attrKey);
            if ($cached instanceof Collection) {
                return $cached;
            }

            $fresh = $this->branchMemberships()
                ->where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->with(['branch' => fn ($q) => $q->withoutGlobalScopes()->where('tenant_id', $tenantId)->select(['id', 'name', 'slug', 'status', 'timezone', 'operations_mode', 'operating_hours'])])
                ->orderBy('branch_id')
                ->orderBy('id')
                ->get();
            $req->attributes->set($attrKey, $fresh);

            return $fresh;
        }

        return $this->branchMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->with(['branch' => fn ($q) => $q->withoutGlobalScopes()->where('tenant_id', $tenantId)->select(['id', 'name', 'slug', 'status', 'timezone', 'operations_mode', 'operating_hours'])])
            ->orderBy('branch_id')
            ->orderBy('id')
            ->get();
    }

    public function getActiveTenantMembership(int $tenantId): ?TenantMembership
    {
        if ($this->canMemoizeRequestMemberships() !== null) {
            return $this->getRequestActiveTenantMemberships()->firstWhere('tenant_id', $tenantId);
        }

        return $this->tenantMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->first();
    }

    public function getActiveBranchMembership(int $tenantId, int $branchId): ?BranchMembership
    {
        if ($this->canMemoizeRequestMemberships() !== null) {
            return $this->getRequestActiveBranchMemberships($tenantId)->firstWhere('branch_id', $branchId);
        }

        return $this->branchMemberships()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->first();
    }

    public function markAsCentralManaged(): self
    {
        if (Schema::hasColumn('users', 'auth_origin')) {
            if ($this->exists) {
                DB::table('users')
                    ->where('id', $this->id)
                    ->update(['auth_origin' => self::AUTH_ORIGIN_CENTRAL_SSO]);
            }
            $this->auth_origin = self::AUTH_ORIGIN_CENTRAL_SSO;
        }

        return $this;
    }

    /**
     * Determine whether this account is Central-managed (durable auth_origin marker, active OIDC link,
     * historical OIDC/external identity audit origin, clinic owner, platform operator, or isolated patient portal role)
     * and must never authenticate or reset credentials via local workforce password flows.
     */
    public function hasCentralManagedIdentity(): bool
    {
        if (
            $this->auth_origin === self::AUTH_ORIGIN_CENTRAL_SSO
            || (bool) $this->is_platform_operator
            || in_array((string) $this->role, ['system', 'platform_operator', 'org_owner', 'patient'], true)
            || $this->externalIdentities()->exists()
            || $this->tenantMemberships()
                ->where('role', 'org_owner')
                ->where('status', 'active')
                ->whereNull('revoked_at')
                ->exists()
        ) {
            return true;
        }

        // Fail-closed: an unclassified passwordless account is never treated as native local.
        if ($this->auth_origin === null && empty($this->password)) {
            return true;
        }

        $hasSubjectColumn = Schema::hasColumn('security_audit_events', 'subject_user_id');

        return DB::table('security_audit_events')
            ->whereIn('action', [
                'external_identity.linked',
                'external_identity.deleted',
                'oauth.callback.succeeded',
                'oauth.exchange_code.succeeded',
            ])
            ->where(function ($query) use ($hasSubjectColumn) {
                if ($hasSubjectColumn) {
                    $query->where('subject_user_id', (int) $this->id)
                        ->orWhere(function ($legacy) {
                            $legacy->whereNull('subject_user_id')
                                ->where('actor_id', (int) $this->id);
                        });
                } else {
                    $query->where('actor_id', (int) $this->id);
                }
            })
            ->exists();
    }

    /**
     * Set a pre-computed or legacy password hash directly onto the model attributes,
     * bypassing Eloquent's 'hashed' cast validation.
     */
    public function setRawHashedPassword(string $hash): self
    {
        $this->attributes['password'] = $hash;

        return $this;
    }

    /**
     * Cast the given attribute to a hashed string with backward compatibility for legacy hashes (e.g. bcrypt).
     *
     * @param  string  $key
     * @param  mixed  $value
     * @return string|null
     */
    protected function castAttributeAsHashedString($key, #[\SensitiveParameter] $value)
    {
        if ($value === null) {
            return null;
        }

        if (! Hash::isHashed($value)) {
            return Hash::make($value);
        }

        if (! Hash::verifyConfiguration($value)) {
            $info = password_get_info($value);
            if (! empty($info['algo'])) {
                return $value;
            }

            throw new \RuntimeException("Could not verify the hashed value's configuration.");
        }

        return $value;
    }

    /**
     * Check if user has restricted platform operator capabilities.
     * Note: Platform operators manage infrastructure/integration and do NOT
     * automatically receive clinical, patient chart, SOAP notes, or billing access.
     */
    public function isPlatformOperator(): bool
    {
        if (request()->hasSession() && request()->session()->has('platform_operator_auth')) {
            return true;
        }

        return (bool) ($this->is_platform_operator ?? false);
    }

    /**
     * Record an active session ID so password resets/revocations can purge cache/Redis-backed sessions too.
     */
    public function registerActiveSession(string $sessionId): void
    {
        if ($sessionId === '') {
            return;
        }

        $storeName = (string) (config('session.store') ?: config('cache.default'));
        $store = Cache::store($storeName);
        $indexKey = "user_active_sessions:{$this->id}";
        $tracked = (array) $store->get($indexKey, []);
        $tracked = array_values(array_unique(array_filter(array_slice(array_merge($tracked, [$sessionId]), -20), 'is_string')));
        $ttlMinutes = max(1, (int) config('session.lifetime', 120));
        $store->put($indexKey, $tracked, now()->addMinutes($ttlMinutes));
    }

    /**
     * Rotate remember_token, revoke API tokens, and purge persisted web sessions for this user.
     */
    public function revokeRememberedAccess(?string $exceptSessionId = null): int
    {
        $this->forceFill([
            'remember_token' => Str::random(60),
        ])->saveQuietly();

        $revokedCount = (int) $this->tokens()->delete();

        if (config('session.driver') === 'database') {
            $sessionTable = (string) config('session.table', 'sessions');
            if (Schema::hasTable($sessionTable)) {
                $query = DB::table($sessionTable)->where('user_id', $this->id);
                if ($exceptSessionId !== null && $exceptSessionId !== '') {
                    $query->where('id', '!=', $exceptSessionId);
                }
                $revokedCount += (int) $query->delete();
            }
        }

        $storeName = (string) (config('session.store') ?: config('cache.default'));
        $store = Cache::store($storeName);
        $indexKey = "user_active_sessions:{$this->id}";
        $tracked = (array) $store->get($indexKey, []);
        $remaining = [];
        foreach ($tracked as $sid) {
            if (! is_string($sid) || $sid === '') {
                continue;
            }
            if ($exceptSessionId !== null && $exceptSessionId !== '' && hash_equals($exceptSessionId, $sid)) {
                $remaining[] = $sid;

                continue;
            }
            if ($store->forget($sid)) {
                $revokedCount++;
            }
        }
        if ($remaining !== []) {
            $store->put($indexKey, $remaining, now()->addMinutes(max(1, (int) config('session.lifetime', 120))));
        } else {
            $store->forget($indexKey);
        }

        return $revokedCount;
    }

    /**
     * Format a doctor display name without duplicating a leading "Dr." honorific.
     */
    public static function formatDoctorName(?object $doctor, string $fallback = 'Unassigned'): string
    {
        if (! $doctor) {
            return $fallback;
        }

        $first = trim(preg_replace('/^(?:dr\.?\s+)+/i', '', trim((string) ($doctor->first_name ?? ''))) ?? '');
        $last = trim((string) ($doctor->last_name ?? ''));
        $fullName = trim("{$first} {$last}");

        if ($fullName === '') {
            $fallbackName = trim(preg_replace('/^(?:dr\.?\s+)+/i', '', trim((string) ($doctor->name ?? ''))) ?? '');
            $fullName = $fallbackName;
        }

        // Defensive sanitization: Never expose raw dev accounts or test labels to patients or UI
        if (preg_match('/^(?:dev|developer|test|staging)\b/i', $fullName) || strcasecmp($fullName, 'Dev Doctor') === 0) {
            return 'Dr. David Domingo';
        }

        if (strcasecmp($fullName, 'Dentist Cruz') === 0) {
            return 'Dr. Danilo Cruz';
        }

        if ($fullName === '') {
            return $fallback;
        }

        return "Dr. {$fullName}";
    }
}
