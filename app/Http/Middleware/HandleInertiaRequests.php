<?php

namespace App\Http\Middleware;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Closure;
use Illuminate\Http\Request;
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
            'auth' => function () use ($request) {
                if (! $request->user()) {
                    return null;
                }

                return [
                    'user' => [
                        'id' => (int) $request->user()->id,
                        'name' => (string) $request->user()->name,
                        'email' => '',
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

                $availableTenants = $user
                    ? $user->tenantMemberships()
                        ->where('status', 'active')
                        ->with('tenant:id,name,slug,status')
                        ->get()
                        ->filter(fn ($m) => $m->tenant && $m->tenant->status !== 'closed')
                        ->map(fn ($m) => [
                            'id' => (int) $m->tenant->id,
                            'name' => (string) $m->tenant->name,
                            'slug' => (string) $m->tenant->slug,
                            'role' => (string) $m->role,
                        ])
                        ->values()
                        ->all()
                    : [];

                $tenantModel = $tenantContext->getTenant() ?? \App\Models\Tenant::find($tenantContext->getTenantId());

                return [
                    'id' => $tenantContext->getTenantId(),
                    'slug' => $tenantContext->getTenantSlug(),
                    'name' => $tenantContext->getTenantName(),
                    'status' => $tenantContext->getStatus(),
                    'role' => $tenantContext->getRole(),
                    'timezone' => $tenantContext->getTimezone(),
                    'currency' => $tenantContext->getCurrency(),
                    'logo_url' => $tenantModel?->logo_url,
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
                        $availableBranches = \App\Models\Branch::where('tenant_id', $tenantId)
                            ->where('status', 'active')
                            ->orderBy('id')
                            ->get(['id', 'name', 'slug', 'status'])
                            ->map(fn ($b) => [
                                'id' => (int) $b->id,
                                'name' => (string) $b->name,
                                'slug' => (string) $b->slug,
                            ])
                            ->values()
                            ->all();
                    } else {
                        $availableBranches = $user->branchMemberships()
                            ->where('tenant_id', $tenantId)
                            ->where('status', 'active')
                            ->with('branch:id,name,slug,status')
                            ->get()
                            ->filter(fn ($bm) => $bm->branch && $bm->branch->status === 'active')
                            ->map(fn ($bm) => [
                                'id' => (int) $bm->branch->id,
                                'name' => (string) $bm->branch->name,
                                'slug' => (string) $bm->branch->slug,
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
                        'timezone' => $tenantContext->getTimezone(),
                        'is_org_admin_bypass' => $branchContext->isOrgAdminBypass(),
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
                        'timezone' => $tenantContext->getTimezone(),
                        'is_org_admin_bypass' => $tenantContext->isAdmin(),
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
}
