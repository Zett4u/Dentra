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
use App\Models\Patient;
use App\Models\Tenant;
use App\Policies\BranchPolicy;
use App\Policies\DataExportPolicy;
use App\Policies\PatientPolicy;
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
        $this->app->singleton(\App\Domains\Realtime\Contracts\RedisStreamServiceInterface::class, \App\Domains\Realtime\Services\RedisStreamService::class);
        $this->app->singleton(\App\Domains\Realtime\Services\OutboxRelayService::class);
        $this->app->singleton(\App\Domains\Notification\Contracts\NotificationOrchestratorInterface::class, \App\Domains\Notification\Services\NotificationOrchestratorService::class);
        $this->app->singleton(\App\Domains\Reminder\Contracts\ReminderEngineInterface::class, \App\Domains\Reminder\Services\ReminderEngineService::class);
        $this->app->singleton(\App\Domains\Reminder\Services\ActionTokenService::class);
        $this->app->singleton(\App\Domains\Notification\Services\ChannelProviderResolver::class, function ($app) {
            $resolver = new \App\Domains\Notification\Services\ChannelProviderResolver;
            $resolver->register('messenger', $app->make(\App\Domains\Notification\Providers\TenantAwareMessengerProvider::class));
            $resolver->register('sms', $app->make(\App\Domains\Notification\Providers\TenantAwareSmsProvider::class));
            $resolver->register('email', $app->make(\App\Domains\Notification\Providers\TenantAwareEmailProvider::class));
            $resolver->register('push', $app->make(\App\Domains\Notification\Providers\TenantAwarePushProvider::class));
            return $resolver;
        });
        $this->app->singleton(\App\Domains\Notification\Services\DeliveryExecutionService::class);
        $this->app->singleton(\App\Services\Auth\PasswordRehashService::class);
        $this->app->singleton(\App\Services\Audit\SecurityAuditService::class);
        $this->app->singleton(\App\Services\Webhook\WebhookSecurityService::class);
        $this->app->singleton(\App\Services\Support\SupportAccessService::class);
        $this->app->singleton(\App\Domains\Document\Contracts\MedicalDocumentStorageInterface::class, \App\Domains\Document\Services\MedicalDocumentStorageService::class);
        $this->app->singleton(\App\Domains\Privacy\Services\PrivacyProcessingInventoryService::class);
        $this->app->singleton(\App\Domains\Privacy\Services\DataRetentionService::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Gate::policy(Tenant::class, TenantPolicy::class);
        Gate::policy(Branch::class, BranchPolicy::class);
        Gate::policy(DataExport::class, DataExportPolicy::class);
        Gate::policy(Patient::class, PatientPolicy::class);

        // Pre-seed chart sequences upon tenant creation to prevent MySQL gap locks
        Tenant::observe(\App\Observers\TenantObserver::class);

        // Opportunistic Argon2id rehash on login
        \Illuminate\Support\Facades\Event::listen(
            \Illuminate\Auth\Events\Attempting::class,
            [\App\Listeners\RehashPasswordOnLogin::class, 'handleAttempting']
        );
        \Illuminate\Support\Facades\Event::listen(
            \Illuminate\Auth\Events\Login::class,
            [\App\Listeners\RehashPasswordOnLogin::class, 'handleLogin']
        );

        // Cap Laravel's remember-me cookie lifetime to 30 days (43,200 minutes) instead of the 400-day default
        $rememberMinutes = max(1, min(43200, (int) config('auth.remember_expire', 43200)));
        $webGuard = \Illuminate\Support\Facades\Auth::guard('web');
        if (method_exists($webGuard, 'setRememberDuration')) {
            $webGuard->setRememberDuration($rememberMinutes);
        }

        // Enforce staging safelist / optional MAIL_ALLOWED_RECIPIENTS allowlist before any SMTP dispatch
        \Illuminate\Support\Facades\Event::listen(
            \Illuminate\Mail\Events\MessageSending::class,
            function (\Illuminate\Mail\Events\MessageSending $event): ?bool {
                $allowlist = (array) config('mail.allowed_recipients', []);
                if (empty($allowlist)) {
                    if (app()->environment('staging') && config('mail.default') === 'smtp') {
                        \Illuminate\Support\Facades\Log::warning('Blocked outbound SMTP email in staging because MAIL_ALLOWED_RECIPIENTS is empty.');

                        return false;
                    }

                    return null;
                }

                $recipients = array_merge(
                    $event->message->getTo(),
                    $event->message->getCc(),
                    $event->message->getBcc()
                );

                foreach ($recipients as $addr) {
                    $email = strtolower(trim($addr->getAddress()));
                    if ($email === '' || ! in_array($email, $allowlist, true)) {
                        \Illuminate\Support\Facades\Log::warning('Blocked outbound email outside MAIL_ALLOWED_RECIPIENTS allowlist.', [
                            'domain' => str_contains($email, '@') ? substr(strrchr($email, '@'), 1) : 'unknown',
                        ]);

                        return false;
                    }
                }

                return null;
            }
        );
    }
}
