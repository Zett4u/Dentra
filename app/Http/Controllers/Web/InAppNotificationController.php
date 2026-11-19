<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\Notification;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class InAppNotificationController extends Controller
{
    private const PAGE_LIMIT = 20;

    private const ALLOWED_SEVERITIES = ['info', 'success', 'warning', 'urgent'];

    /**
     * List persisted in-app notifications strictly scoped to the active tenant,
     * authenticated user, and active branch (or tenant-wide notifications with null branch_id).
     *
     * Never fabricates synthetic notifications; returns empty items and unread_count 0 cleanly.
     */
    public function index(Request $request): JsonResponse
    {
        [$tenantId, $userId, $branchId] = $this->resolveAuthorizedContext($request);

        $baseQuery = $this->scopedBaseQuery($tenantId, $userId, $branchId);

        $unreadCount = (int) (clone $baseQuery)
            ->whereNull('read_at')
            ->count();

        $rows = (clone $baseQuery)
            ->orderByRaw('CASE WHEN read_at IS NULL THEN 0 ELSE 1 END ASC')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::PAGE_LIMIT + 1)
            ->get();

        $hasMore = $rows->count() > self::PAGE_LIMIT;
        $items = $rows
            ->take(self::PAGE_LIMIT)
            ->map(fn (Notification $notification): array => $this->serializeNotification($notification))
            ->values()
            ->all();

        return $this->noStoreJson([
            'unread_count' => $unreadCount,
            'items' => $items,
            'has_more' => $hasMore,
        ]);
    }

    /**
     * Mark a single notification as read strictly for its owner within the active tenant.
     * Returns 404 when the notification does not exist or belongs to another user/tenant/branch.
     */
    public function markRead(Request $request, string $notification): JsonResponse
    {
        [$tenantId, $userId, $branchId] = $this->resolveAuthorizedContext($request);

        if (! ctype_digit($notification)) {
            abort(404, 'Notification not found.');
        }

        $record = $this->scopedBaseQuery($tenantId, $userId, $branchId)
            ->where('id', (int) $notification)
            ->first();

        if (! $record) {
            abort(404, 'Notification not found.');
        }

        if ($record->read_at === null) {
            $record->markAsRead();
            $record->refresh();
        }

        $unreadCount = (int) $this->scopedBaseQuery($tenantId, $userId, $branchId)
            ->whereNull('read_at')
            ->count();

        return $this->noStoreJson([
            'id' => (int) $record->id,
            'read_at' => $record->read_at?->toIso8601String(),
            'unread_count' => $unreadCount,
        ]);
    }

    /**
     * Mark all unread notifications for the authenticated user in the active tenant/branch as read.
     */
    public function markAllRead(Request $request): JsonResponse
    {
        [$tenantId, $userId, $branchId] = $this->resolveAuthorizedContext($request);

        $updated = (int) $this->scopedBaseQuery($tenantId, $userId, $branchId)
            ->whereNull('read_at')
            ->update([
                'read_at' => now(),
                'updated_at' => now(),
            ]);

        return $this->noStoreJson([
            'unread_count' => 0,
            'updated' => $updated,
        ]);
    }

    /**
     * @return array{0: int, 1: int, 2: ?int}
     */
    private function resolveAuthorizedContext(Request $request): array
    {
        $user = $request->user();
        if (! $user) {
            abort(401);
        }

        if ($user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            abort(403, 'Platform operators cannot access tenant clinic notifications.');
        }

        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();

        $tenantId = (int) $tenantContext->getTenantId();
        $userId = (int) $user->id;
        $branchId = $branchContext ? (int) $branchContext->getBranchId() : null;

        return [$tenantId, $userId, $branchId];
    }

    private function scopedBaseQuery(int $tenantId, int $userId, ?int $branchId): Builder
    {
        $query = Notification::query()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId);

        if ($branchId !== null && $branchId > 0) {
            $query->where(function (Builder $q) use ($branchId): void {
                $q->whereNull('data->branch_id')
                    ->orWhere('data->branch_id', $branchId)
                    ->orWhere('data->branch_id', (string) $branchId);
            });
        }

        return $query;
    }

    /**
     * @return array{
     *     id: int,
     *     type: string,
     *     title: string,
     *     body: string,
     *     severity: string,
     *     category: ?string,
     *     action_url: ?string,
     *     read_at: ?string,
     *     created_at: string
     * }
     */
    private function serializeNotification(Notification $notification): array
    {
        $data = is_array($notification->data) ? $notification->data : [];

        return [
            'id' => (int) $notification->id,
            'type' => (string) $notification->type,
            'title' => $this->resolveTitle($notification, $data),
            'body' => $this->resolveBody($data),
            'severity' => $this->resolveSeverity($data),
            'category' => $this->resolveCategory($notification, $data),
            'action_url' => $this->sanitizeActionUrl($data['action_url'] ?? $data['url'] ?? null),
            'read_at' => $notification->read_at?->toIso8601String(),
            'created_at' => $notification->created_at?->toIso8601String() ?? now()->toIso8601String(),
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolveTitle(Notification $notification, array $data): string
    {
        if (is_string($data['title'] ?? null) && trim($data['title']) !== '') {
            return trim($data['title']);
        }

        $type = trim((string) $notification->type);
        if ($type !== '') {
            return Str::headline(str_replace(['.', '_', '-'], ' ', $type));
        }

        return 'Clinic Notification';
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolveBody(array $data): string
    {
        $raw = $data['body'] ?? $data['message'] ?? '';

        return is_string($raw) ? trim($raw) : '';
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolveSeverity(array $data): string
    {
        $raw = strtolower(trim((string) ($data['severity'] ?? 'info')));

        if (in_array($raw, self::ALLOWED_SEVERITIES, true)) {
            return $raw;
        }

        return match ($raw) {
            'danger', 'error', 'critical' => 'urgent',
            default => 'info',
        };
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolveCategory(Notification $notification, array $data): ?string
    {
        if (is_string($data['category'] ?? null) && trim($data['category']) !== '') {
            return trim($data['category']);
        }

        if (is_string($notification->reference_type) && trim($notification->reference_type) !== '') {
            return trim($notification->reference_type);
        }

        return null;
    }

    /**
     * Strictly restrict action_url to internal /app/... paths so open redirects are impossible.
     */
    private function sanitizeActionUrl(mixed $rawUrl): ?string
    {
        if (! is_string($rawUrl)) {
            return null;
        }

        $url = trim($rawUrl);
        if ($url === '' || strlen($url) > 512) {
            return null;
        }

        if (str_starts_with($url, '//') || str_contains($url, '\\') || preg_match('/[\x00-\x1F\x7F]/', $url) === 1) {
            return null;
        }

        if (! str_starts_with($url, '/app/')) {
            return null;
        }

        $parsed = parse_url($url);
        if ($parsed === false || isset($parsed['scheme']) || isset($parsed['host']) || isset($parsed['user'])) {
            return null;
        }

        return $url;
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
