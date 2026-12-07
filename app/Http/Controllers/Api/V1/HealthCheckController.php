<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\Schema;
use Throwable;

class HealthCheckController extends Controller
{
    /**
     * Public operational health and satellite configuration readiness probe.
     * Note: Reports public health and configuration presence only; never claims
     * live authenticated Central pairing without an active OIDC/webhook exchange.
     */
    public function __invoke(): JsonResponse
    {
        $dbHealthy = false;
        $migrationsReady = false;
        $redisHealthy = false;

        try {
            DB::connection()->getPdo();
            $dbHealthy = true;
            $migrationsReady = Schema::hasTable('migrations') && Schema::hasTable('tenants');
        } catch (Throwable) {
            $dbHealthy = false;
        }

        $redisRequired = in_array(
            'redis',
            [(string) config('cache.default'), (string) config('queue.default'), (string) config('session.driver')],
            true
        );

        try {
            if ($redisRequired) {
                Redis::connection()->ping();
            }
            $redisHealthy = true;
        } catch (Throwable) {
            // In local/testing array cache mode, Redis may not be required
            $redisHealthy = ! $redisRequired;
        }

        $webhookConfigured = ! empty(config('services.xoftware.webhook_secret'))
            || ! empty(config('services.xoftware.webhook_previous_secret'))
            || ! empty(config('services.xoftware_x.jwks_url'));

        $allowlist = (array) config('mail.allowed_recipients', []);
        $deliveryMode = (string) config('mail.delivery_mode', 'allowlist');
        $mailBlockedByPolicy = app()->environment('staging')
            && config('mail.default') === 'smtp'
            && empty($allowlist)
            && $deliveryMode !== 'operational';

        $overallHealthy = $dbHealthy && $migrationsReady && (! $redisRequired || $redisHealthy);

        return response()->json([
            'status' => $overallHealthy ? 'ok' : 'degraded',
            'service' => 'dentra-clinic-v2',
            'timestamp' => now()->toIso8601String(),
            'checks' => [
                'database' => $dbHealthy ? 'ok' : 'error',
                'migrations' => $migrationsReady ? 'ok' : 'pending',
                'cache_queue' => $redisHealthy ? 'ok' : 'degraded',
                'mail_delivery' => $mailBlockedByPolicy ? 'blocked_by_staging_policy' : 'ready',
            ],
            'mail_delivery' => [
                'mailer' => (string) config('mail.default'),
                'delivery_mode' => $deliveryMode,
                'allowlist_configured' => ! empty($allowlist),
                'allowlist_count' => count($allowlist),
                'status' => $mailBlockedByPolicy ? 'blocked_by_staging_policy' : 'ready',
            ],
            'central_integration' => [
                'webhook_verification_configured' => $webhookConfigured,
            ],
        ], $overallHealthy ? 200 : 503);
    }
}
