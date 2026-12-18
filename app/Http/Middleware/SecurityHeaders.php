<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SecurityHeaders
{
    /**
     * Apply OWASP ASVS 5.0.x and Gate 4 Section 29 Browser Security Headers.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        // Record authenticated session ID (post-login/regeneration) for cross-store session revocation
        $user = $request->user();
        if ($user && $request->hasSession() && method_exists($user, 'registerActiveSession')) {
            $sid = $request->session()->getId();
            if ($sid !== '' && ($request->session()->get('_tracked_sid') !== $sid || (int) $request->session()->get('_tracked_uid') !== (int) $user->id)) {
                $user->registerActiveSession($sid);
                $request->session()->put(['_tracked_sid' => $sid, '_tracked_uid' => (int) $user->id]);
            }
        }

        // Anti-clickjacking
        $response->headers->set('X-Frame-Options', 'DENY');

        // Prevent MIME type sniffing
        $response->headers->set('X-Content-Type-Options', 'nosniff');

        // Referrer policy
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');

        // Disable obsolete XSS filter in favor of CSP
        $response->headers->set('X-XSS-Protection', '0');

        // Hardware permissions policy (least privilege)
        $response->headers->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

        // Content Security Policy
        $csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self';";
        $response->headers->set('Content-Security-Policy', $csp);

        // HSTS (HTTP Strict Transport Security)
        if ($request->isSecure() || config('octane.https') || app()->environment('production')) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }

        return $response;
    }
}
