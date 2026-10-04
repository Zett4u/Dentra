<?php

namespace App\Providers;

use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Export\Services\DataExportAuthorizationService;
use App\Domains\Export\Services\TenantDataExportService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\Branch;
use App\Models\DataExport;
use App\Models\Tenant;
use App\Policies\BranchPolicy;
use App\Policies\DataExportPolicy;
use App\Policies\TenantPolicy;
use App\Services\Crypto\CryptoService;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->singleton(CryptoService::class);
        $this->app->singleton(EntitlementResolver::class, MockSubscriptionProvider::class);
        $this->app->singleton(CapabilityResolver::class, CapabilityResolverService::class);
        $this->app->singleton(DataExportAuthorization::class, DataExportAuthorizationService::class);
        $this->app->singleton(TenantDataExport::class, TenantDataExportService::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Gate::policy(Tenant::class, TenantPolicy::class);
        Gate::policy(Branch::class, BranchPolicy::class);
        Gate::policy(DataExport::class, DataExportPolicy::class);
    }
}
