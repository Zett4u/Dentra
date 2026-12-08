<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserNotificationPreference extends Model
{
    use BelongsToTenant;

    public const SOUND_ALL = 'all';

    public const SOUND_IMPORTANT_ONLY = 'important_only';

    public const SOUND_MUTED = 'muted';

    public const VALID_SOUND_MODES = [
        self::SOUND_ALL,
        self::SOUND_IMPORTANT_ONLY,
        self::SOUND_MUTED,
    ];

    protected $fillable = [
        'tenant_id',
        'user_id',
        'sound_mode',
        'push_enabled',
        'quiet_hours_enabled',
        'quiet_hours_start',
        'quiet_hours_end',
        'timezone',
        'category_preferences',
    ];

    protected $casts = [
        'tenant_id' => 'integer',
        'user_id' => 'integer',
        'push_enabled' => 'boolean',
        'quiet_hours_enabled' => 'boolean',
        'category_preferences' => 'array',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * Return existing preference record or default attributes without forcing a write on reads.
     *
     * @return array<string, mixed>
     */
    public static function resolvePayload(int $tenantId, int $userId, string $defaultTimezone = 'Asia/Manila'): array
    {
        $pref = static::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->first();

        return [
            'sound_mode' => $pref?->sound_mode ?? self::SOUND_ALL,
            'push_enabled' => $pref === null ? true : (bool) ($pref->push_enabled ?? true),
            'quiet_hours_enabled' => (bool) ($pref?->quiet_hours_enabled ?? false),
            'quiet_hours_start' => $pref?->quiet_hours_start ?? '22:00',
            'quiet_hours_end' => $pref?->quiet_hours_end ?? '07:00',
            'timezone' => $pref?->timezone ?: $defaultTimezone,
            'category_preferences' => is_array($pref?->category_preferences) ? $pref->category_preferences : [],
        ];
    }

    public static function isPushEnabledForCategory(int $tenantId, int $userId, string $category): bool
    {
        $pref = static::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->first();

        if ($pref !== null && $pref->push_enabled === false) {
            return false;
        }

        $categories = is_array($pref?->category_preferences) ? $pref->category_preferences : [];
        if ($category !== '' && array_key_exists($category, $categories)) {
            return (bool) $categories[$category];
        }

        return true;
    }
}
