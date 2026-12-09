<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Authenticates internal Nginx -> Node SSE gateway authorization subrequests
 * using a constant-time HMAC derived from APP_KEY (or explicit SSE_GATEWAY_SECRET).
 */
class EnsureSseGatewaySecret
{
    public function handle(Request $request, Closure $next): Response
    {
        $expected = $this->expectedSecret();
        $provided = (string) $request->header('X-Sse-Gateway-Secret', '');

        if ($expected === '' || $provided === '' || ! hash_equals($expected, $provided)) {
            return response()->json(['error' => 'FORBIDDEN_INTERNAL_GATEWAY'], 403)
                ->header('Cache-Control', 'no-store, private');
        }

        return $next($request);
    }

    private function expectedSecret(): string
    {
        $explicit = (string) config('services.sse.gateway_secret', '');
        if ($explicit !== '') {
            return $explicit;
        }

        $appKey = (string) config('app.key', '');

        return $appKey !== '' ? hash_hmac('sha256', 'dentra-sse-gateway', $appKey) : '';
    }
}
