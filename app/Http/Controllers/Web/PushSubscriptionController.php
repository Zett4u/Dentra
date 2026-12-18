<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\UserNotificationPreference;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class PushSubscriptionController extends Controller
{
    public function status(Request $request): JsonResponse
    {
        [$tenantId, $userId] = $this->resolveAuthorizedContext($request);

        $currentEndpointHash = $request->query('current_endpoint_hash');
        $normalizedHash = is_string($currentEndpointHash) && preg_match('/^[a-f0-9]{64}$/i', $currentEndpointHash) === 1
            ? strtolower($currentEndpointHash)
            : null;

        $enabled = $this->isWebPushConfigured();
        $prefs = UserNotificationPreference::resolvePayload($tenantId, $userId);

        $devices = PushSubscription::query()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->active()
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->get()
            ->map(fn (PushSubscription $sub): array => $sub->toSafeArray($normalizedHash))
            ->values()
            ->all();

        return $this->noStoreJson([
            'enabled' => $enabled,
            'vapid_public_key' => $enabled ? (string) config('notifications.web_push.vapid.public_key') : null,
            'push_enabled' => (bool) ($prefs['push_enabled'] ?? true),
            'devices' => $devices,
        ]);
    }

    public function subscribe(Request $request): JsonResponse
    {
        [$tenantId, $userId, $branchId, $user] = $this->resolveAuthorizedContext($request);

        if (! $this->isWebPushConfigured()) {
            return $this->noStoreJson([
                'message' => 'Web Push is not configured on this server yet.',
            ], 503);
        }

        $validated = $request->validate([
            'endpoint' => ['required', 'string', 'max:2000'],
            'keys' => ['required', 'array'],
            'keys.p256dh' => ['required', 'string', 'min:40', 'max:255'],
            'keys.auth' => ['required', 'string', 'min:16', 'max:128'],
            'content_encoding' => ['nullable', 'string', 'in:aes128gcm,aesgcm'],
            'device_name' => ['nullable', 'string', 'max:120'],
        ]);

        $endpoint = trim((string) $validated['endpoint']);
        if (! $this->isValidPushEndpoint($endpoint)) {
            return $this->noStoreJson([
                'message' => 'Push endpoint must be a valid HTTPS URL.',
                'errors' => ['endpoint' => ['Push endpoint must be a valid HTTPS URL.']],
            ], 422);
        }

        $p256dh = trim((string) $validated['keys']['p256dh']);
        $auth = trim((string) $validated['keys']['auth']);

        $decodedPublicKey = $this->decodeBase64Any($p256dh);
        $decodedAuth = $this->decodeBase64Any($auth);

        if ($decodedPublicKey === null || strlen($decodedPublicKey) !== 65 || ord($decodedPublicKey[0]) !== 0x04) {
            return $this->noStoreJson([
                'message' => 'Invalid Web Push client public key (p256dh).',
                'errors' => ['keys.p256dh' => ['Invalid P-256 ECDH public key payload.']],
            ], 422);
        }

        if ($decodedAuth === null || strlen($decodedAuth) < 16) {
            return $this->noStoreJson([
                'message' => 'Invalid Web Push client authentication secret.',
                'errors' => ['keys.auth' => ['Invalid Web Push authentication secret.']],
            ], 422);
        }

        $deviceName = isset($validated['device_name']) && trim((string) $validated['device_name']) !== ''
            ? mb_substr(trim((string) $validated['device_name']), 0, 120)
            : $this->deriveDeviceName($request);

        $userAgent = $request->userAgent()
            ? mb_substr((string) $request->userAgent(), 0, 255)
            : null;

        $contentEncoding = (string) ($validated['content_encoding'] ?? 'aes128gcm');

        // Re-verify active user and tenant membership server-side
        $membershipExists = TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->exists();

        $tenantActive = Tenant::withoutGlobalScopes()
            ->where('id', $tenantId)
            ->where('status', 'active')
            ->exists();

        if (! $membershipExists || ! $tenantActive || ($user->status ?? '') !== 'active') {
            return $this->noStoreJson([
                'message' => 'Your account or clinic membership is not active.',
            ], 403);
        }

        [$subscription, $created] = DB::transaction(function () use (
            $tenantId,
            $userId,
            $branchId,
            $endpoint,
            $p256dh,
            $auth,
            $contentEncoding,
            $deviceName,
            $userAgent
        ): array {
            $existing = PushSubscription::query()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $userId)
                ->where('endpoint', $endpoint)
                ->lockForUpdate()
                ->first();

            if ($existing) {
                $existing->update([
                    'branch_id' => $branchId,
                    'device_name' => $deviceName,
                    'user_agent' => $userAgent,
                    'public_key' => $p256dh,
                    'auth_token' => $auth,
                    'content_encoding' => $contentEncoding,
                    'status' => 'active',
                    'consecutive_failures' => 0,
                    'last_error' => null,
                    'revoked_at' => null,
                    'last_seen_at' => now(),
                ]);

                return [$existing->fresh(), false];
            }

            try {
                $createdSub = PushSubscription::create([
                    'tenant_id' => $tenantId,
                    'user_id' => $userId,
                    'branch_id' => $branchId,
                    'device_name' => $deviceName,
                    'user_agent' => $userAgent,
                    'endpoint' => $endpoint,
                    'public_key' => $p256dh,
                    'auth_token' => $auth,
                    'content_encoding' => $contentEncoding,
                    'status' => 'active',
                    'consecutive_failures' => 0,
                    'last_seen_at' => now(),
                ]);

                return [$createdSub, true];
            } catch (QueryException) {
                $winner = PushSubscription::query()
                    ->where('tenant_id', $tenantId)
                    ->where('user_id', $userId)
                    ->where('endpoint', $endpoint)
                    ->firstOrFail();

                $winner->update([
                    'branch_id' => $branchId,
                    'device_name' => $deviceName,
                    'user_agent' => $userAgent,
                    'public_key' => $p256dh,
                    'auth_token' => $auth,
                    'content_encoding' => $contentEncoding,
                    'status' => 'active',
                    'consecutive_failures' => 0,
                    'last_error' => null,
                    'revoked_at' => null,
                    'last_seen_at' => now(),
                ]);

                return [$winner->fresh(), false];
            }
        });

        return $this->noStoreJson([
            'success' => true,
            'subscription' => $subscription->toSafeArray($subscription->endpointHash()),
        ], $created ? 201 : 200);
    }

    public function unsubscribe(Request $request): JsonResponse
    {
        [$tenantId, $userId] = $this->resolveAuthorizedContext($request);

        $validated = $request->validate([
            'endpoint' => ['nullable', 'string', 'max:2000'],
            'endpoint_hash' => ['nullable', 'string', 'size:64'],
        ]);

        $endpoint = isset($validated['endpoint']) ? trim((string) $validated['endpoint']) : '';
        $endpointHash = isset($validated['endpoint_hash']) ? strtolower(trim((string) $validated['endpoint_hash'])) : '';

        if ($endpoint === '' && $endpointHash === '') {
            return $this->noStoreJson([
                'message' => 'Either endpoint or endpoint_hash is required.',
            ], 422);
        }

        $subscriptions = PushSubscription::query()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->active()
            ->get()
            ->filter(function (PushSubscription $sub) use ($endpoint, $endpointHash): bool {
                if ($endpoint !== '' && hash_equals((string) $sub->endpoint, $endpoint)) {
                    return true;
                }

                return $endpointHash !== '' && hash_equals($sub->endpointHash(), $endpointHash);
            });

        $revokedCount = 0;
        foreach ($subscriptions as $sub) {
            if ($sub->markRevoked('user_unsubscribed')) {
                $revokedCount++;
            }
        }

        return $this->noStoreJson([
            'success' => true,
            'revoked_count' => $revokedCount,
        ]);
    }

    public function destroy(Request $request, string $subscription): JsonResponse
    {
        [$tenantId, $userId] = $this->resolveAuthorizedContext($request);

        if (! ctype_digit($subscription)) {
            abort(404, 'Push subscription not found.');
        }

        $record = PushSubscription::query()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('id', (int) $subscription)
            ->first();

        if (! $record) {
            abort(404, 'Push subscription not found.');
        }

        $record->markRevoked('user_removed_device');

        return $this->noStoreJson([
            'success' => true,
            'id' => (int) $record->id,
        ]);
    }

    /**
     * @return array{0: int, 1: int, 2: ?int, 3: User}
     */
    private function resolveAuthorizedContext(Request $request): array
    {
        $user = $request->user();
        if (! $user) {
            abort(401);
        }

        if ($user->deleted_at !== null || ($user->status ?? '') !== 'active') {
            abort(403, 'Account is not active.');
        }

        if ($user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            abort(403, 'Platform operators cannot register clinic tenant push subscriptions.');
        }

        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();

        $tenantId = (int) $tenantContext->getTenantId();
        $userId = (int) $user->id;
        $branchId = $branchContext ? (int) $branchContext->getBranchId() : null;

        return [$tenantId, $userId, $branchId, $user];
    }

    private function isWebPushConfigured(): bool
    {
        if (! (bool) config('notifications.web_push.enabled', false)) {
            return false;
        }

        $publicKey = trim((string) config('notifications.web_push.vapid.public_key', ''));
        $privateKey = trim((string) config('notifications.web_push.vapid.private_key', ''));

        return $publicKey !== '' && $privateKey !== '';
    }

    private function isValidPushEndpoint(string $endpoint): bool
    {
        if (filter_var($endpoint, FILTER_VALIDATE_URL) === false) {
            return false;
        }

        $parsed = parse_url($endpoint);
        if (! is_array($parsed) || empty($parsed['scheme']) || empty($parsed['host'])) {
            return false;
        }

        $scheme = strtolower((string) $parsed['scheme']);
        $host = trim(strtolower((string) $parsed['host']), '[]');

        if ($scheme === 'http') {
            return app()->environment(['local', 'testing']) && in_array($host, ['localhost', '127.0.0.1'], true);
        }

        if ($scheme !== 'https') {
            return false;
        }

        // SSRF guard: block localhost, internal/cluster hostnames, and private/reserved IPs
        if (
            in_array($host, ['localhost', '127.0.0.1', '::1', '0.0.0.0', 'metadata.google.internal'], true)
            || str_ends_with($host, '.localhost')
            || str_ends_with($host, '.local')
            || str_ends_with($host, '.internal')
            || ! str_contains($host, '.')
        ) {
            return false;
        }

        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
        }

        $resolved = @gethostbynamel($host);
        if (is_array($resolved)) {
            foreach ($resolved as $ip) {
                if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
                    return false;
                }
            }
        }

        return true;
    }

    private function decodeBase64Any(string $value): ?string
    {
        if ($value === '') {
            return null;
        }

        $normalized = strtr($value, '-_', '+/');
        $padLen = (4 - (strlen($normalized) % 4)) % 4;
        $normalized .= str_repeat('=', $padLen);

        $decoded = base64_decode($normalized, true);

        return $decoded === false ? null : $decoded;
    }

    private function deriveDeviceName(Request $request): string
    {
        $ua = strtolower((string) ($request->userAgent() ?? ''));
        if ($ua === '') {
            return 'Clinic Browser';
        }

        $browser = match (true) {
            str_contains($ua, 'edg/') => 'Edge',
            str_contains($ua, 'firefox/') => 'Firefox',
            str_contains($ua, 'chrome/') => 'Chrome',
            str_contains($ua, 'safari/') => 'Safari',
            default => 'Browser',
        };

        $os = match (true) {
            str_contains($ua, 'iphone') || str_contains($ua, 'ipad') => 'iOS',
            str_contains($ua, 'android') => 'Android',
            str_contains($ua, 'windows') => 'Windows',
            str_contains($ua, 'mac os') => 'macOS',
            str_contains($ua, 'linux') => 'Linux',
            default => 'Device',
        };

        return "{$browser} on {$os}";
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function noStoreJson(array $payload, int $status = 200): JsonResponse
    {
        return response()
            ->json($payload, $status)
            ->header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
            ->header('Pragma', 'no-cache');
    }
}
