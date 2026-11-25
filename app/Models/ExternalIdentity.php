<?php

namespace App\Models;

use App\Services\Audit\SecurityAuditService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class ExternalIdentity extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'issuer',
        'subject',
        'linked_at',
    ];

    protected $casts = [
        'linked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::created(function (ExternalIdentity $identity): void {
            if ($identity->user_id && Schema::hasColumn('users', 'auth_origin')) {
                DB::table('users')
                    ->where('id', (int) $identity->user_id)
                    ->update(['auth_origin' => User::AUTH_ORIGIN_CENTRAL_SSO]);
            }
        });

        static::deleted(function (ExternalIdentity $identity): void {
            if ($identity->user_id && Schema::hasColumn('users', 'auth_origin')) {
                DB::table('users')
                    ->where('id', (int) $identity->user_id)
                    ->update(['auth_origin' => User::AUTH_ORIGIN_CENTRAL_SSO]);
            }

            try {
                $actorId = Auth::check() ? (int) Auth::id() : null;
                $actorType = $actorId !== null ? 'user' : 'system';

                app(SecurityAuditService::class)->logSecurityEvent(
                    actorType: $actorType,
                    actorId: $actorId,
                    action: 'external_identity.deleted',
                    tenantId: null,
                    resourceType: 'external_identity',
                    resourceId: (string) $identity->id,
                    context: [
                        'issuer' => $identity->issuer,
                        'subject_user_id' => (int) $identity->user_id,
                    ],
                    subjectUserId: (int) $identity->user_id
                );
            } catch (\Throwable) {
                // Non-blocking audit fallback for direct model deletes
            }
        });
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
