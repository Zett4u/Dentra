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

        try {
            if (config('cache.default') === 'redis' || config('queue.default') === 'redis') {
                Redis::connection()->ping();
            }
            $redisHealthy = true;
        } catch (Throwable) {
            // In local/testing array cache mode, Redis may not be required
            $redisHealthy = in_array(config('cache.default'), ['array', 'file', 'database'], true);
        }

        $oidcConfigured = ! empty(config('services.xoftware_x.client_id'))
            && ! empty(config('services.xoftware_x.identity_url'))
            && ! empty(config('services.xoftware_x.token_url'));

        $webhookConfigured = ! empty(config('services.xoftware.webhook_secret'))
            || ! empty(config('services.xoftware.webhook_previous_secret'))
            || ! empty(config('services.xoftware_x.jwks_url'));

        $overallHealthy = $dbHealthy && $migrationsReady;

        return response()->json([
            'status' => $overallHealthy ? 'ok' : 'degraded',
            'service' => 'dentra-clinic-v2',
            'environment' => config('app.env'),
            'timestamp' => now()->toIso8601String(),
            'checks' => [
                'database' => $dbHealthy ? 'ok' : 'error',
                'migrations' => $migrationsReady ? 'ok' : 'pending',
                'cache_queue' => $redisHealthy ? 'ok' : 'degraded',
            ],
            'central_integration' => [
                'enabled' => (bool) config('services.xoftware_x.enabled', false),
                'oidc_configured' => $oidcConfigured,
                'webhook_verification_configured' => $webhookConfigured,
                'pairing_verification_note' => 'Public health probe verifies local runtime and configuration presence only; live SSO and signed webhook pairing require authenticated flow verification.',
            ],
        ], $overallHealthy ? 200 : 503);
    }
}

