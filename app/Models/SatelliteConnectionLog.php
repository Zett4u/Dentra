<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class SatelliteConnectionLog extends Model
{
    use HasFactory;

    public $timestamps = false;

    protected $table = 'satellite_connection_logs';

    protected $fillable = [
        'event_type',
        'direction',
        'status',
        'latency_ms',
        'endpoint',
        'payload_summary',
        'ip_address',
        'actor_user_id',
        'created_at',
    ];

    protected $casts = [
        'payload_summary' => 'array',
        'created_at' => 'datetime',
    ];

    public static function record(
        string $eventType,
        string $direction = 'internal',
        string $status = 'success',
        ?int $latencyMs = null,
        ?string $endpoint = null,
        array $payloadSummary = [],
        ?string $ipAddress = null,
        ?int $actorUserId = null
    ): self {
        // Redact any possible sensitive keys in payload summary
        $sanitized = self::sanitizePayloadSummary($payloadSummary);

        return static::create([
            'event_type' => $eventType,
            'direction' => $direction,
            'status' => $status,
            'latency_ms' => $latencyMs,
            'endpoint' => $endpoint,
            'payload_summary' => $sanitized,
            'ip_address' => $ipAddress,
            'actor_user_id' => $actorUserId ?? auth()->id(),
            'created_at' => now(),
        ]);
    }

    private static function sanitizePayloadSummary(array $payload): array
    {
        $sanitized = [];
        $sensitiveKeys = ['key', 'secret', 'token', 'private', 'password', 'signature', 'ciphertext', 'email', 'phone'];

        foreach ($payload as $k => $v) {
            $lower = strtolower((string) $k);
            $isSensitive = false;
            foreach ($sensitiveKeys as $sk) {
                if (str_contains($lower, $sk)) {
                    $isSensitive = true;
                    break;
                }
            }

            if ($isSensitive) {
                if (is_string($v) && strlen($v) > 8) {
                    $sanitized[$k] = substr($v, 0, 4) . '...' . substr($v, -4);
                } else {
                    $sanitized[$k] = '[REDACTED]';
                }
            } elseif (is_array($v)) {
                $sanitized[$k] = self::sanitizePayloadSummary($v);
            } else {
                $sanitized[$k] = $v;
            }
        }

        return $sanitized;
    }
}

