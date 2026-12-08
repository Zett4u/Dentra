<?php

namespace App\Http\Middleware;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Notification;
use App\Models\UserNotificationPreference;
use App\Models\TenantMembership;
use App\Models\WorkforceInvitation;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Inertia\Middleware;
use Symfony\Component\HttpFoundation\Response;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that is loaded on the first page visit.
     *
     * @var string
     */
    protected $rootView = 'app';

    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly NavigationCapabilityModel $navigationCapabilityModel,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Determine the current asset version.
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * SECURITY & PRIVACY INVARIANT (RA 10173 / S1-05 Section 2 & 5):
     * 1. Lazy closures evaluate strictly at render time after ResolveTenantContext
     *    and ResolveBranchContext have executed.
     * 2. Unauthenticated requests receive strictly null operational props.
     * 3. Patient records, encrypted payloads, blind indexes, and PHI must NEVER
     *    be added to global shared Inertia props.
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'csrf_token' => fn () => csrf_token(),
            'auth' => function () use ($request) {
                if (! $request->user()) {
                    return null;
                }

                return [
                    'user' => [
                        'id' => (int) $request->user()->id,
                        'first_name' => (string) ($request->user()->first_name ?? ''),
                        'middle_name' => (string) ($request->user()->middle_name ?? ''),
                        'last_name' => (string) ($request->user()->last_name ?? ''),
                        'suffix' => (string) ($request->user()->suffix ?? ''),
                        'name' => (string) $request->user()->name,
                        'email' => (string) ($request->user()->email ?? ''),
                        'phone' => (string) ($request->user()->phone ?? ''),
                        'is_platform_operator' => (bool) ($request->user()->isPlatformOperator()),
                    ],
                ];
            },
            'tenant' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }
                $tenantContext = TenantContext::current();
                $user = $request->user();
                $tenantId = $tenantContext->getTenantId();

                $activeMemberships = $user
                    ? $user->getRequestActiveTenantMemberships()
                    : collect();

                $currentMembership = $activeMemberships->firstWhere('tenant_id', $tenantId);
                if ($user && $request->route() !== null && $request->isMethodSafe()) {
                    $memo = $request->attributes->get('_dentra_tenant_membership');
                    if (! is_array($memo)) {
                        $memo = [];
                    }
                    $memo[((int) $user->id).':'.$tenantId] = $currentMembership;
                    $request->attributes->set('_dentra_tenant_membership', $memo);
                }

                $availableTenants = $activeMemberships
                    ->filter(fn ($m) => $m->tenant && $m->tenant->status !== 'closed')
                    ->map(fn ($m) => [
                        'id' => (int) $m->tenant->id,
                        'name' => (string) $m->tenant->name,
                        'slug' => (string) $m->tenant->slug,
                        'role' => (string) $m->role,
                    ])
                    ->values()
                    ->all();

                $tenantModel = $tenantContext->getTenant() ?? \App\Models\Tenant::find($tenantId);

                return [
                    'id' => $tenantId,
                    'slug' => $tenantContext->getTenantSlug(),
                    'name' => $tenantContext->getTenantName(),
                    'status' => $tenantContext->getStatus(),
                    'role' => $tenantContext->getRole(),
                    'staff_category' => $currentMembership?->staff_category ?: null,
                    'timezone' => $tenantContext->getTimezone(),
                    'currency' => $tenantContext->getCurrency(),
                    'operations_mode' => $tenantModel?->operations_mode ?? 'team_based',
                    'logo_url' => $tenantModel?->logo_url,
                    'short_name' => $tenantModel?->short_name,
                    'brand_primary_color' => $tenantModel?->brand_primary_color,
                    'available_tenants' => $availableTenants,
                ];
            },
            'branch' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }
                $branchContext = BranchContext::current();
                $tenantContext = TenantContext::current();
                $user = $request->user();
                $tenantId = $tenantContext->getTenantId();

                $availableBranches = [];
                if ($user) {
                    if ($tenantContext->isAdmin()) {
                        $loadBranches = fn () => \App\Models\Branch::where('tenant_id', $tenantId)
                            ->where('status', 'active')
                            ->orderBy('id')
                            ->get(['id', 'name', 'slug', 'status', 'timezone', 'operations_mode', 'operating_hours'])
                            ->map(fn ($b) => [
                                'id' => (int) $b->id,
                                'name' => (string) $b->name,
                                'slug' => (string) $b->slug,
                                'timezone' => $b->timezone,
                                'operations_mode' => $b->operations_mode ?? 'inherited',
                                'structured_hours' => $b->getStructuredOperatingHours(),
                            ])
                            ->values()
                            ->all();
                        $availableBranches = ! app()->runningUnitTests()
                            ? Cache::remember("inertia:branches:{$tenantId}", 10, $loadBranches)
                            : $loadBranches();
                    } else {
                        $availableBranches = $user->getRequestActiveBranchMemberships($tenantId)
                            ->filter(fn ($bm) => $bm->branch && $bm->branch->status === 'active')
                            ->map(fn ($bm) => [
                                'id' => (int) $bm->branch->id,
                                'name' => (string) $bm->branch->name,
                                'slug' => (string) $bm->branch->slug,
                                'timezone' => $bm->branch->timezone,
                                'operations_mode' => $bm->branch->operations_mode ?? 'inherited',
                                'structured_hours' => $bm->branch->getStructuredOperatingHours(),
                            ])
                            ->values()
                            ->all();
                    }
                }

                if ($branchContext) {
                    return [
                        'id' => $branchContext->getBranchId(),
                        'name' => $branchContext->getBranchName(),
                        'status' => $branchContext->getStatus(),
                        'role' => $branchContext->getRole(),
                        'timezone' => $branchContext->getBranch()?->getTimezone() ?? $tenantContext->getTimezone(),
                        'operations_mode' => $branchContext->getOperationsMode() ?? 'inherited',
                        'is_org_admin_bypass' => $branchContext->isOrgAdminBypass(),
                        'structured_hours' => $branchContext->getBranch()?->getStructuredOperatingHours()
                            ?? \App\Models\Branch::getDefaultOperatingHours(),
                        'available_branches' => $availableBranches,
                    ];
                }

                if (! empty($availableBranches)) {
                    $fallbackBranch = $availableBranches[0];

                    return [
                        'id' => $fallbackBranch['id'],
                        'name' => $fallbackBranch['name'],
                        'status' => 'active',
                        'role' => $tenantContext->getRole(),
                        'timezone' => $fallbackBranch['timezone'] ?? $tenantContext->getTimezone(),
                        'operations_mode' => $fallbackBranch['operations_mode'] ?? 'inherited',
                        'is_org_admin_bypass' => $tenantContext->isAdmin(),
                        'structured_hours' => $fallbackBranch['structured_hours'] ?? \App\Models\Branch::getDefaultOperatingHours(),
                        'available_branches' => $availableBranches,
                    ];
                }

                return null;
            },
            'capabilities' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return [];
                }

                return $this->resolveRequestCapabilities($request);
            },
            'navigation' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }

                return $this->navigationCapabilityModel->buildNavigation(
                    $request->user(),
                    TenantContext::current(),
                    BranchContext::current(),
                    $this->resolveRequestCapabilities($request),
                    $this->resolveRequestEffectiveAccess($request)
                );
            },
            'effectiveAccess' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }

                return $this->resolveRequestEffectiveAccess($request);
            },
            'subscriptionSummary' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }

                return $this->resolveSubscriptionSummary($request);
            },
            'unreadNotificationsCount' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return 0;
                }

                return $this->resolveUnreadNotificationsCount($request);
            },
            'notificationPreferences' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }

                return $this->resolveNotificationPreferences($request);
            },
            'flash' => fn () => [
                'success' => $request->session()->get('success'),
                'error' => $request->session()->get('error'),
                'registeredPatient' => $request->session()->get('registeredPatient'),
            ],
        ];
    }

    /**
     * Enforce strict non-cacheable headers on authenticated Inertia responses.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = parent::handle($request, $next);

        if ($request->user() !== null) {
            $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            $response->headers->set('Pragma', 'no-cache');
        }

        return $response;
    }

    /**
     * Request-scoped memoization for resolved capabilities on the active Request instance.
     *
     * @return array<string, bool>
     */
    private function resolveRequestCapabilities(Request $request): array
    {
        $cached = $request->attributes->get('_inertia_resolved_capabilities');
        if (is_array($cached)) {
            return $cached;
        }

        $capabilities = $this->capabilityResolver->resolveCapabilities(
            $request->user(),
            TenantContext::current(),
            BranchContext::current()
        );
        $request->attributes->set('_inertia_resolved_capabilities', $capabilities);

        return $capabilities;
    }

    /**
     * Request-scoped memoization for effectiveAccess so navigation and effectiveAccess share one build.
     *
     * @return array<string, mixed>
     */
    private function resolveRequestEffectiveAccess(Request $request): array
    {
        $cached = $request->attributes->get('_inertia_effective_access');
        if (is_array($cached)) {
            return $cached;
        }

        $effectiveAccess = $this->navigationCapabilityModel->buildEffectiveAccess(
            $request->user(),
            TenantContext::current(),
            BranchContext::current(),
            $this->resolveRequestCapabilities($request)
        );
        $request->attributes->set('_inertia_effective_access', $effectiveAccess);

        return $effectiveAccess;
    }

    private function resolveAuthenticatedTenantSession(Request $request): bool
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        return $user !== null
            && $tenantContext !== null
            && $tenantContext->getUserId() > 0
            && $tenantContext->getRole() !== 'guest';
    }

    /**
     * Authoritative subscription & seat projection strictly gated to org_owner / admin.
     * Never exposed to staff, dental_assistant, doctor, branch_admin, patient, or platform operators.
     *
     * @return ?array{
     *     plan_code: string,
     *     plan_label: string,
     *     status: string,
     *     days_remaining: ?int,
     *     expires_at: ?string,
     *     renewal_date_label: ?string,
     *     used_seats: int,
     *     reserved_seats: int,
     *     max_seats: ?int,
     *     can_renew: bool,
     *     upgrade_route: string
     * }
     */
    private function resolveSubscriptionSummary(Request $request): ?array
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        if (! $user || ! $tenantContext) {
            return null;
        }

        // Strict isolation: platform operators must not receive tenant billing projections
        if ($user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            return null;
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $effectiveAccessProjection = $this->resolveRequestEffectiveAccess($request);
        $tenantRole = (string) ($effectiveAccessProjection['role'] ?? $tenantContext->getRole());

        // Strict RBAC: billing/subscription summary ONLY for org_owner and admin
        if (! in_array($tenantRole, ['org_owner', 'admin'], true)) {
            return null;
        }

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $subState = $effectiveAccess->getSubscriptionState();
        $planCode = $effectiveAccess->getPlanCode();
        $entitlements = $effectiveAccess->getEntitlements();

        $branch = BranchContext::current()?->getBranch();
        $timezone = $branch?->getTimezone() ?? ($tenantContext->getTimezone() ?: 'Asia/Manila');

        $expiresAt = $effectiveAccess->getExpiresAt();
        $gracePeriodEndsAt = $effectiveAccess->getGracePeriodEndsAt();

        $targetDate = null;
        if ($subState === SubscriptionState::GRACE_PERIOD && $gracePeriodEndsAt !== null) {
            $targetDate = CarbonImmutable::instance($gracePeriodEndsAt)->setTimezone($timezone);
        } elseif ($expiresAt !== null) {
            $targetDate = CarbonImmutable::instance($expiresAt)->setTimezone($timezone);
        }

        $daysRemaining = null;
        $renewalDateLabel = null;
        if ($targetDate !== null) {
            $nowLocal = CarbonImmutable::now($timezone);
            $diffDays = (int) $nowLocal->startOfDay()->diffInDays($targetDate->startOfDay(), false);
            $daysRemaining = max(0, $diffDays);
            $renewalDateLabel = $targetDate->format('M j, Y');
        }

        $resolveCounts = static function () use ($tenantId): array {
            $used = (int) TenantMembership::where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->count();
            $pending = (int) WorkforceInvitation::where('tenant_id', $tenantId)
                ->where('status', 'pending')
                ->whereNull('accepted_at')
                ->whereNull('revoked_at')
                ->where('expires_at', '>', now())
                ->count();

            return ['used' => $used, 'pending' => $pending];
        };

        $seatCounts = ! app()->runningUnitTests()
            ? Cache::remember("inertia:seats:{$tenantId}", 10, $resolveCounts)
            : $resolveCounts();
        $usedSeats = (int) ($seatCounts['used'] ?? 0);
        $pendingInvitations = (int) ($seatCounts['pending'] ?? 0);

        $rawMaxUsers = $entitlements['max_users'] ?? data_get($entitlements, 'users.limit');
        $normalizedPlan = strtolower($planCode);
        $isProOrHigher = str_contains($normalizedPlan, 'pro') || str_contains($normalizedPlan, 'enterprise');
        $maxSeats = is_numeric($rawMaxUsers) ? (int) $rawMaxUsers : ($isProOrHigher ? 25 : 5);

        return [
            'plan_code' => $planCode,
            'plan_label' => $this->formatPlanLabel($planCode, $subState),
            'status' => $subState->value,
            'is_paid' => $subState === SubscriptionState::ACTIVE || $subState === SubscriptionState::EXPIRING,
            'is_trial' => $subState === SubscriptionState::TRIAL,
            'days_remaining' => $daysRemaining,
            'expires_at' => $expiresAt !== null ? CarbonImmutable::instance($expiresAt)->toIso8601String() : null,
            'renewal_date_label' => $renewalDateLabel,
            'used_seats' => $usedSeats,
            'reserved_seats' => $usedSeats + $pendingInvitations,
            'max_seats' => $maxSeats,
            'can_renew' => true,
            'upgrade_route' => '/app/admin/preferences',
        ];
    }

    /**
     * Lightweight indexed unread in-app notification count scoped to active tenant, user, and branch.
     */
    private function resolveUnreadNotificationsCount(Request $request): int
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        if (! $user || ! $tenantContext) {
            return 0;
        }

        if ($user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            return 0;
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = BranchContext::current()?->getBranchId();

        $countQuery = function () use ($tenantId, $user, $branchId): int {
            $query = Notification::query()
                ->where('tenant_id', $tenantId)
                ->where('user_id', (int) $user->id)
                ->unarchived()
                ->notExpired()
                ->whereNull('read_at');

            if ($branchId !== null && $branchId > 0) {
                $query->forBranch((int) $branchId);
            }

            return (int) $query->count();
        };

        if (! app()->runningUnitTests()) {
            $bKey = (int) ($branchId ?? 0);

            return (int) Cache::remember("inertia:unread:{$tenantId}:{$user->id}:{$bKey}", 5, $countQuery);
        }

        return $countQuery();
    }

    /**
     * @return array<string, mixed>|null
     */
    private function resolveNotificationPreferences(Request $request): ?array
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        if (! $user || ! $tenantContext || $user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            return null;
        }

        return UserNotificationPreference::resolvePayload(
            (int) $tenantContext->getTenantId(),
            (int) $user->id,
            $tenantContext->getTimezone() ?? 'Asia/Manila'
        );
    }

    private function formatPlanLabel(string $planCode, ?SubscriptionState $subState = null): string
    {
        $normalized = strtolower(trim($planCode));

        if ($subState === SubscriptionState::TRIAL || $normalized === 'trial') {
            if (str_contains($normalized, 'pro')) {
                return 'Pro Trial (Unpaid)';
            }
            if (str_contains($normalized, 'enterprise')) {
                return 'Enterprise Trial (Unpaid)';
            }

            return 'Trial Plan (Unpaid)';
        }

        if ($normalized === 'trial_expired') {
            return 'Trial Expired';
        }

        if (str_contains($normalized, 'enterprise')) {
            return 'Enterprise Plan';
        }

        if (str_contains($normalized, 'pro')) {
            return 'Pro Plan';
        }

        if (str_contains($normalized, 'starter') || str_contains($normalized, 'basic')) {
            return 'Starter Plan';
        }

        $headline = Str::headline(str_replace(['_', '-'], ' ', $planCode));

        return str_ends_with(strtolower($headline), 'plan') ? $headline : $headline.' Plan';
    }
}
