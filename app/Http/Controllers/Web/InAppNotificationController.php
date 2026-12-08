<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\ClinicalFollowUp;
use App\Models\Invoice;
use App\Models\Notification;
use App\Models\PatientAvailabilityInvitation;
use App\Models\User;
use App\Models\UserNotificationPreference;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

class InAppNotificationController extends Controller
{
    private const PAGE_LIMIT = 20;

    private const MAX_LIMIT = 50;

    private const ALLOWED_SEVERITIES = ['info', 'success', 'warning', 'urgent'];

    public function __construct(
        private readonly NotificationRecipientResolver $recipientResolver,
        private readonly OutboxRelayService $outboxRelayService,
        private readonly RedisStreamServiceInterface $redisStreamService
    ) {}

    /**
     * Serve the full Notification & Action Center Inertia page on browser navigation,
     * OR the lightweight JSON feed for NotificationBell / API clients.
     */
    public function index(Request $request): JsonResponse|InertiaResponse
    {
        [$tenantId, $userId, $branchId, $tenantContext] = $this->resolveAuthorizedContext($request);

        if ($request->wantsJson()) {
            return $this->feed($request);
        }

        return Inertia::render('Notifications/Center', [
            'initialTab' => $request->query('tab') === 'actions' ? 'actions' : 'inbox',
            'initialTaskId' => ctype_digit((string) $request->query('task_id', '')) ? (int) $request->query('task_id') : null,
            'initialOpenNotificationId' => ctype_digit((string) $request->query('open', '')) ? (int) $request->query('open') : null,
            'preferences' => UserNotificationPreference::resolvePayload(
                $tenantId,
                $userId,
                $tenantContext->getTimezone() ?? 'Asia/Manila'
            ),
        ]);
    }

    /**
     * Cursor-paginated, branch-scoped JSON feed for dropdown bell and full Notification Center inbox.
     */
    public function feed(Request $request): JsonResponse
    {
        [$tenantId, $userId, $branchId] = $this->resolveAuthorizedContext($request);

        $statusFilter = (string) $request->query('status', 'all');
        $categoryFilter = trim((string) $request->query('category', ''));
        $priorityFilter = trim((string) $request->query('priority', ''));
        $search = trim((string) $request->query('q', ''));
        $beforeId = (int) $request->query('before_id', 0);
        $limit = min(self::MAX_LIMIT, max(5, (int) $request->query('limit', self::PAGE_LIMIT)));

        $isFilteredQuery = $request->hasAny(['status', 'category', 'priority', 'q', 'before_id', 'limit']);

        $baseQuery = $this->scopedBaseQuery($tenantId, $userId, $branchId);
        $unreadCount = (int) (clone $baseQuery)
            ->whereNull('read_at')
            ->count();

        $listQuery = (clone $this->scopedBaseQuery($tenantId, $userId, $branchId, includeArchived: $statusFilter === 'archived'));

        if ($statusFilter === 'unread') {
            $listQuery->whereNull('read_at');
        } elseif ($statusFilter === 'read') {
            $listQuery->whereNotNull('read_at');
        } elseif ($statusFilter === 'archived') {
            $listQuery->whereNotNull('archived_at');
        }

        if ($categoryFilter !== '' && $categoryFilter !== 'all') {
            $listQuery->where('category', $categoryFilter);
        }

        if ($priorityFilter !== '' && $priorityFilter !== 'all') {
            $listQuery->where('priority', $priorityFilter);
        }

        if ($search !== '') {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $search).'%';
            $listQuery->where(function (Builder $q) use ($like): void {
                $q->where('data->title', 'like', $like)
                    ->orWhere('data->body', 'like', $like)
                    ->orWhere('data->patient_name', 'like', $like)
                    ->orWhere('type', 'like', $like);
            });
        }

        if ($beforeId > 0) {
            $listQuery->where('id', '<', $beforeId);
        }

        if ($beforeId > 0 || $isFilteredQuery) {
            $rows = $listQuery->orderByDesc('id')->limit($limit + 1)->get();
        } else {
            $rows = $listQuery
                ->orderByRaw('CASE WHEN read_at IS NULL THEN 0 ELSE 1 END ASC')
                ->orderByDesc('created_at')
                ->orderByDesc('id')
                ->limit($limit + 1)
                ->get();
        }

        $hasMore = $rows->count() > $limit;
        $sliced = $rows->take($limit);
        $items = $sliced
            ->map(fn (Notification $notification): array => $this->serializeNotification($notification))
            ->values()
            ->all();

        $responsePayload = [
            'unread_count' => $unreadCount,
            'items' => $items,
            'has_more' => $hasMore,
        ];

        if ($isFilteredQuery) {
            $responsePayload['next_before_id'] = $hasMore ? (int) $sliced->last()?->id : null;
        }

        return $this->noStoreJson($responsePayload);
    }

    /**
     * Mark a single notification as read strictly for its owner within the active tenant.
     */
    public function markRead(Request $request, string $notification): JsonResponse
    {
        [$tenantId, $userId, $branchId] = $this->resolveAuthorizedContext($request);

        if (! ctype_digit($notification)) {
            abort(404, 'Notification not found.');
        }

        $record = $this->scopedBaseQuery($tenantId, $userId, $branchId, includeArchived: true)
            ->where('id', (int) $notification)
            ->first();

        if (! $record) {
            abort(404, 'Notification not found.');
        }

        if ($record->read_at === null) {
            $record->markAsRead();
            $record->refresh();
            $this->bustUnreadAndSync($tenantId, $userId, $branchId, (int) $record->id);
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

        $this->bustUnreadAndSync($tenantId, $userId, $branchId, null);

        return $this->noStoreJson([
            'unread_count' => 0,
            'updated' => $updated,
        ]);
    }

    /**
     * Archive a personal notification (independent of any Action Item state).
     */
    public function archive(Request $request, string $notification): JsonResponse
    {
        [$tenantId, $userId, $branchId] = $this->resolveAuthorizedContext($request);

        if (! ctype_digit($notification)) {
            abort(404, 'Notification not found.');
        }

        $record = $this->scopedBaseQuery($tenantId, $userId, $branchId, includeArchived: true)
            ->where('id', (int) $notification)
            ->first();

        if (! $record) {
            abort(404, 'Notification not found.');
        }

        if ($record->archived_at === null) {
            $record->update([
                'archived_at' => now(),
                'read_at' => $record->read_at ?? now(),
            ]);
            $this->bustUnreadAndSync($tenantId, $userId, $branchId, (int) $record->id);
        }

        $unreadCount = (int) $this->scopedBaseQuery($tenantId, $userId, $branchId)
            ->whereNull('read_at')
            ->count();

        return $this->noStoreJson([
            'id' => (int) $record->id,
            'archived_at' => $record->fresh()?->archived_at?->toIso8601String(),
            'unread_count' => $unreadCount,
        ]);
    }

    /**
     * Server-authoritative destination resolver: revalidates current appointment/resource state
     * and active branch authorization before redirecting or returning target URL.
     */
    public function open(Request $request, string $notification): JsonResponse
    {
        [$tenantId, $userId, $branchId, $tenantContext] = $this->resolveAuthorizedContext($request);
        $user = $request->user();

        if (! ctype_digit($notification)) {
            abort(404, 'Notification not found.');
        }

        $record = $this->scopedBaseQuery($tenantId, $userId, $branchId, includeArchived: true)
            ->where('id', (int) $notification)
            ->first();

        if (! $record) {
            abort(404, 'Notification not found.');
        }

        if ($record->read_at === null) {
            $record->markAsRead();
            $this->bustUnreadAndSync($tenantId, $userId, $branchId, (int) $record->id);
        }

        [$resolvedUrl, $available, $notice] = $this->resolveLiveDestination($record, $user, $tenantContext, $branchId);

        return $this->noStoreJson([
            'available' => $available,
            'action_url' => $resolvedUrl,
            'notice' => $notice,
        ]);
    }

    public function preferences(Request $request): JsonResponse
    {
        [$tenantId, $userId, , $tenantContext] = $this->resolveAuthorizedContext($request);

        return $this->noStoreJson([
            'preferences' => UserNotificationPreference::resolvePayload(
                $tenantId,
                $userId,
                $tenantContext->getTimezone() ?? 'Asia/Manila'
            ),
        ]);
    }

    public function updatePreferences(Request $request): JsonResponse
    {
        [$tenantId, $userId, , $tenantContext] = $this->resolveAuthorizedContext($request);

        $validated = $request->validate([
            'sound_mode' => ['required', 'string', 'in:all,important_only,muted'],
            'push_enabled' => ['nullable', 'boolean'],
            'quiet_hours_enabled' => ['required', 'boolean'],
            'quiet_hours_start' => ['nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'quiet_hours_end' => ['nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'timezone' => ['nullable', 'timezone:all'],
            'category_preferences' => ['nullable', 'array'],
        ]);

        $sanitizedCategories = [];
        if (is_array($validated['category_preferences'] ?? null)) {
            foreach ($validated['category_preferences'] as $catKey => $catVal) {
                if (is_string($catKey) && preg_match('/^[a-z0-9_.-]{1,40}$/', $catKey) === 1) {
                    $sanitizedCategories[$catKey] = (bool) $catVal;
                }
            }
        }

        $existingPref = UserNotificationPreference::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->first();

        $pref = UserNotificationPreference::updateOrCreate(
            [
                'tenant_id' => $tenantId,
                'user_id' => $userId,
            ],
            [
                'sound_mode' => $validated['sound_mode'],
                'push_enabled' => array_key_exists('push_enabled', $validated)
                    ? (bool) $validated['push_enabled']
                    : ($existingPref?->push_enabled ?? true),
                'quiet_hours_enabled' => (bool) $validated['quiet_hours_enabled'],
                'quiet_hours_start' => $validated['quiet_hours_start'] ?? '22:00',
                'quiet_hours_end' => $validated['quiet_hours_end'] ?? '07:00',
                'timezone' => $validated['timezone'] ?? ($tenantContext->getTimezone() ?? 'Asia/Manila'),
                'category_preferences' => $sanitizedCategories,
            ]
        );

        return $this->noStoreJson([
            'success' => true,
            'preferences' => UserNotificationPreference::resolvePayload($tenantId, $userId, $pref->timezone),
        ]);
    }

    /**
     * @return array{0: int, 1: int, 2: ?int, 3: TenantContext}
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

        return [$tenantId, $userId, $branchId, $tenantContext];
    }

    private function scopedBaseQuery(int $tenantId, int $userId, ?int $branchId, bool $includeArchived = false): Builder
    {
        $query = Notification::query()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->notExpired();

        if (! $includeArchived) {
            $query->unarchived();
        }

        if ($branchId !== null && $branchId > 0) {
            $query->forBranch($branchId);
        }

        return $query;
    }

    /**
     * @return array{0: ?string, 1: bool, 2: ?string}
     */
    private function resolveLiveDestination(Notification $notification, User $user, TenantContext $tenantContext, ?int $branchId): array
    {
        $tenantId = (int) $tenantContext->getTenantId();
        $tenantRole = $tenantContext->getRole();
        $data = is_array($notification->data) ? $notification->data : [];
        $fallback = $this->sanitizeActionUrl($data['action_url'] ?? $data['url'] ?? null);
        $activeBranch = (int) ($branchId ?? ($notification->branch_id ?? 0));

        if ($notification->reference_type === 'appointment' && $notification->reference_id) {
            $appt = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find((int) $notification->reference_id);

            if (! $appt || ($activeBranch > 0 && (int) $appt->branch_id !== $activeBranch)) {
                return ['/app/calendar', false, 'This appointment is no longer available in the active branch.'];
            }

            if ($tenantRole === 'doctor' && $appt->patient_id && ! $this->recipientResolver->isDoctorAssignedToPatient($tenantId, (int) $appt->branch_id, (int) $appt->patient_id, (int) $user->id)) {
                return ['/app/notifications', false, 'Your access to this patient appointment has been revoked following reassignment.'];
            }

            $dayStr = $appt->appointment_day instanceof \DateTimeInterface
                ? $appt->appointment_day->format('Y-m-d')
                : substr((string) ($appt->appointment_day ?? ''), 0, 10);

            return [
                "/app/calendar?date={$dayStr}&appointment_id={$appt->id}&source=notification",
                true,
                null,
            ];
        }

        if ($notification->reference_type === 'availability_invitation' && $notification->reference_id) {
            $inv = PatientAvailabilityInvitation::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find((int) $notification->reference_id);

            if (! $inv || ($activeBranch > 0 && (int) $inv->branch_id !== $activeBranch)) {
                return ['/app/follow-ups', false, 'This availability invitation is unavailable in the active branch.'];
            }

            if ($tenantRole === 'doctor' && ! $this->recipientResolver->isDoctorAssignedToPatient($tenantId, (int) $inv->branch_id, (int) $inv->patient_id, (int) $user->id)) {
                return ['/app/notifications', false, 'Your access to this patient invitation has been revoked following reassignment.'];
            }

            if ($inv->appointment_id && $inv->decision_status === PatientAvailabilityInvitation::DECISION_CONFIRMED) {
                return ["/app/calendar?appointment_id={$inv->appointment_id}&source=notification", true, null];
            }

            $tab = in_array($inv->status, [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED], true)
                ? 'ready_to_schedule'
                : 'all';

            return ["/app/follow-ups?tab={$tab}&invitation_id={$inv->id}", true, null];
        }

        if ($notification->reference_type === 'clinical_follow_up' && $notification->reference_id) {
            $cf = ClinicalFollowUp::withoutGlobalScopes()->where('tenant_id', $tenantId)->find((int) $notification->reference_id);
            if (! $cf || ($activeBranch > 0 && (int) $cf->branch_id !== $activeBranch)) {
                return ['/app/follow-ups?section=clinical_recalls', false, 'Clinical follow-up record unavailable in active branch.'];
            }

            if ($tenantRole === 'doctor' && $cf->patient_id && ! $this->recipientResolver->isDoctorAssignedToPatient($tenantId, (int) $cf->branch_id, (int) $cf->patient_id, (int) $user->id)) {
                return ['/app/notifications', false, 'Your access to this patient follow-up has been revoked following reassignment.'];
            }

            return ["/app/follow-ups?section=clinical_recalls&followup_id={$cf->id}", true, null];
        }

        if ($notification->reference_type === 'invoice' && $notification->reference_id) {
            $inv = Invoice::withoutGlobalScopes()->where('tenant_id', $tenantId)->find((int) $notification->reference_id);
            if (! $inv || ($activeBranch > 0 && (int) $inv->branch_id !== $activeBranch)) {
                return ['/app/billing', false, 'Invoice unavailable in active branch.'];
            }

            if ($activeBranch > 0 && ! $this->recipientResolver->authorizeUserForBranch($user, $tenantId, $activeBranch, ['billing.view', 'billing.process_payment'], null, allowOrgAdminBypass: true)) {
                return ['/app/notifications', false, 'Your billing permission for this invoice has changed.'];
            }

            return ["/app/billing/invoices/{$inv->id}", true, null];
        }

        return [$fallback ?? '/app/notifications', true, null];
    }

    private function bustUnreadAndSync(int $tenantId, int $userId, ?int $branchId, ?int $notificationId): void
    {
        Cache::forget("inertia:unread:{$tenantId}:{$userId}:0");
        if ($branchId !== null && $branchId > 0) {
            Cache::forget("inertia:unread:{$tenantId}:{$userId}:{$branchId}");
        }

        DB::afterCommit(function () use ($tenantId, $userId, $branchId, $notificationId): void {
            $sseEvent = $this->outboxRelayService->record(
                tenantId: $tenantId,
                eventType: 'notification.read_sync',
                payload: [
                    'notification_id' => $notificationId,
                    'branch_id' => $branchId,
                    'synced_at' => now()->toISOString(),
                ],
                branchId: $branchId,
                userId: $userId
            );
            OutboxRelayService::publishImmediate($this->redisStreamService, $sseEvent);
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeNotification(Notification $notification): array
    {
        $data = is_array($notification->data) ? $notification->data : [];
        $payload = [
            'id' => (int) $notification->id,
            'type' => (string) $notification->type,
            'title' => $this->resolveTitle($notification, $data),
            'body' => $this->resolveBody($data),
            'severity' => $this->resolveSeverity($data),
            'category' => $this->resolveCategory($notification, $data),
            'priority' => $notification->priority ?? ($data['priority'] ?? 'normal'),
            'patient_name' => is_string($data['patient_name'] ?? null) ? $data['patient_name'] : null,
            'schedule_label' => is_string($data['schedule_label'] ?? null) ? $data['schedule_label'] : null,
            'action_label' => is_string($data['action_label'] ?? null) ? $data['action_label'] : null,
            'action_item_id' => $notification->action_item_id ? (int) $notification->action_item_id : null,
            'action_url' => $this->sanitizeActionUrl($data['action_url'] ?? $data['url'] ?? null),
            'read_at' => $notification->read_at?->toIso8601String(),
            'archived_at' => $notification->archived_at?->toIso8601String(),
            'created_at' => $notification->created_at?->toIso8601String() ?? now()->toIso8601String(),
        ];

        return $payload;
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
        if (is_string($notification->category ?? null) && $notification->category !== 'general') {
            return $notification->category;
        }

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
