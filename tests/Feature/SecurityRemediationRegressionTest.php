<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notification\Drivers\DisabledExternalChannelDriver;
use App\Domains\Notification\Drivers\WebPushVapidDriver;
use App\Domains\Notification\Services\ProviderDriverFactory;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Models\NotificationDelivery;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantProviderConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Config;
use Tests\TestCase;

class SecurityRemediationRegressionTest extends TestCase
{
    use RefreshDatabase;

    public function test_reconcile_central_skips_cleanly_when_xoftware_integration_is_disabled(): void
    {
        SatellitePairingTrust::query()->delete();
        Config::set('services.xoftware_x.enabled', false);

        $exitCode = Artisan::call('tenants:reconcile-central');
        $this->assertSame(0, $exitCode);
        $this->assertStringContainsString('Skipped:', Artisan::output());
    }

    public function test_reconcile_central_fails_closed_when_enabled_but_unpaired(): void
    {
        SatellitePairingTrust::query()->delete();
        Config::set('services.xoftware_x.enabled', true);

        $exitCode = Artisan::call('tenants:reconcile-central');
        $this->assertSame(1, $exitCode);
    }

    public function test_stub_external_notification_drivers_fail_closed_when_stubs_disabled(): void
    {
        Config::set('notifications.external_drivers.allow_stubs', false);
        $factory = app(ProviderDriverFactory::class);

        $this->assertInstanceOf(WebPushVapidDriver::class, $factory->make('web_push_vapid'));

        foreach (['meta_messenger_api', 'platform_default_messenger', 'platform_default_email', 'platform_default_sms', 'mailgun', 'semaphore'] as $driverName) {
            $driver = $factory->make($driverName);
            $this->assertInstanceOf(DisabledExternalChannelDriver::class, $driver);

            $result = $driver->dispatch(new NotificationDelivery, new TenantProviderConfig(['channel' => 'messenger', 'driver' => $driverName, 'mode' => 'platform']));
            $this->assertFalse($result->isSuccess());
        }
    }

    public function test_reminder_engine_blocks_unenabled_external_channels_even_when_called_directly(): void
    {
        $tenant = Tenant::create([
            'name' => 'Clinic Gate 5',
            'slug' => 'clinic-gate5',
            'status' => 'active',
        ]);
        $admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Gate5',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        Config::set('notifications.external_drivers.channels.messenger', false);
        Config::set('notifications.external_drivers.channels.sms', false);

        $engine = app(ReminderEngineService::class);
        $this->assertFalse($engine->isChannelEntitled($tenant, 'messenger'));
        $this->assertFalse($engine->isChannelEntitled($tenant, 'sms'));
    }
}
