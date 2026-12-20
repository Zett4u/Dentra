<?php

namespace App\Providers;

use App\Domains\Document\Contracts\MedicalDocumentStorageInterface;
use App\Domains\Document\Services\MedicalDocumentStorageService;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Export\Services\DataExportAuthorizationService;
use App\Domains\Export\Services\TenantDataExportService;
use App\Domains\Notification\Contracts\NotificationOrchestratorInterface;
use App\Domains\Notification\Providers\TenantAwareEmailProvider;
use App\Domains\Notification\Providers\TenantAwareMessengerProvider;
use App\Domains\Notification\Providers\TenantAwarePushProvider;
use App\Domains\Notification\Providers\TenantAwareSmsProvider;
use App\Domains\Notification\Services\ChannelProviderResolver;
use App\Domains\Notification\Services\DeliveryExecutionService;
use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Privacy\Services\DataRetentionService;
use App\Domains\Privacy\Services\PrivacyProcessingInventoryService;
use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Realtime\Services\RedisStreamService;
use App\Domains\Reminder\Contracts\ReminderEngineInterface;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Providers\DatabaseEntitlementResolver;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Listeners\RehashPasswordOnLogin;
use App\Models\Branch;
use App\Models\DataExport;
use App\Models\Patient;
use App\Models\Tenant;
use App\Observers\TenantObserver;
use App\Policies\BranchPolicy;
use App\Policies\DataExportPolicy;
use App\Policies\PatientPolicy;
use App\Policies\TenantPolicy;
use App\Services\Audit\SecurityAuditService;
use App\Services\Auth\PasswordRehashService;
use App\Services\Crypto\CryptoService;
use App\Services\Support\SupportAccessService;
use App\Services\Webhook\WebhookSecurityService;
use Illuminate\Auth\Events\Attempting;
use Illuminate\Auth\Events\Login;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->singleton(CryptoService::class);
        $this->app->singleton(
            EntitlementResolver::class,
            $this->app->environment(['testing', 'local'])
                ? MockSubscriptionProvider::class
                : DatabaseEntitlementResolver::class
        );
        $this->app->singleton(CapabilityResolver::class, CapabilityResolverService::class);
        $this->app->singleton(DataExportAuthorization::class, DataExportAuthorizationService::class);
        $this->app->singleton(TenantDataExport::class, TenantDataExportService::class);
        $this->app->singleton(RedisStreamServiceInterface::class, RedisStreamService::class);
        $this->app->singleton(OutboxRelayService::class);
        $this->app->singleton(NotificationOrchestratorInterface::class, NotificationOrchestratorService::class);
        $this->app->singleton(ReminderEngineInterface::class, ReminderEngineService::class);
        $this->app->singleton(ActionTokenService::class);
        $this->app->singleton(ChannelProviderResolver::class, function ($app) {
            $resolver = new ChannelProviderResolver;
            $resolver->register('messenger', $app->make(TenantAwareMessengerProvider::class));
            $resolver->register('sms', $app->make(TenantAwareSmsProvider::class));
            $resolver->register('email', $app->make(TenantAwareEmailProvider::class));
            $resolver->register('push', $app->make(TenantAwarePushProvider::class));

            return $resolver;
        });
        $this->app->singleton(DeliveryExecutionService::class);
        $this->app->singleton(PasswordRehashService::class);
        $this->app->singleton(SecurityAuditService::class);
        $this->app->singleton(WebhookSecurityService::class);
        $this->app->singleton(SupportAccessService::class);
        $this->app->singleton(MedicalDocumentStorageInterface::class, MedicalDocumentStorageService::class);
        $this->app->singleton(PrivacyProcessingInventoryService::class);
        $this->app->singleton(DataRetentionService::class);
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
        Tenant::observe(TenantObserver::class);

        // Opportunistic Argon2id rehash on login
        Event::listen(
            Attempting::class,
            [RehashPasswordOnLogin::class, 'handleAttempting']
        );
        Event::listen(
            Login::class,
            [RehashPasswordOnLogin::class, 'handleLogin']
        );

        // Cap Laravel's remember-me cookie lifetime to 30 days (43,200 minutes) instead of the 400-day default
        $rememberMinutes = max(1, min(43200, (int) config('auth.remember_expire', 43200)));
        $webGuard = Auth::guard('web');
        if (method_exists($webGuard, 'setRememberDuration')) {
            $webGuard->setRememberDuration($rememberMinutes);
        }

        // Enforce staging safelist / optional MAIL_ALLOWED_RECIPIENTS allowlist before any SMTP dispatch
        Event::listen(
            MessageSending::class,
            function (MessageSending $event): ?bool {
                $allowlist = (array) config('mail.allowed_recipients', []);
                if (empty($allowlist)) {
                    if (
                        app()->environment('staging')
                        && config('mail.default') === 'smtp'
                        && config('mail.delivery_mode', 'allowlist') !== 'operational'
                    ) {
                        Log::warning('Blocked outbound SMTP email in staging because MAIL_ALLOWED_RECIPIENTS is empty and MAIL_DELIVERY_MODE is not operational.');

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
                        Log::warning('Blocked outbound email outside MAIL_ALLOWED_RECIPIENTS allowlist.', [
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
