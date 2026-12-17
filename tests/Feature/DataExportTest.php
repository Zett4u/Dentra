<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Crypto\CryptoService;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class DataExportTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    public function test_tenant_data_export_generation_and_checksum_integrity(): void
    {
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Alpha Clinic', 'slug' => 'alpha', 'status' => 'active']);
        $branch = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Branch 1', 'slug' => 'b1', 'status' => 'active']);

        $admin = User::create(['first_name' => 'Alex', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);
        TenantContext::set($ctx);

        $exportService = app(TenantDataExport::class);

        // 1. Request export
        $export = $exportService->requestExport($admin, $ctx);
        $this->assertEquals('pending', $export->status);
        $this->assertEquals($tenant->id, $export->tenant_id);

        // 2. Process export
        $exportService->processExport($export);
        $export->refresh();

        $this->assertEquals('completed', $export->status);
        $this->assertNotNull($export->archive_path);
        $this->assertNotNull($export->checksum);
        $this->assertTrue(Storage::disk('local')->exists($export->archive_path));

        // 3. Verify file content matches checksum and is encrypted
        $content = Storage::disk('local')->get($export->archive_path);
        $this->assertEquals($export->checksum, hash('sha256', $content));

        // Decrypt envelope using CryptoService to verify contents
        $cryptoService = app(CryptoService::class);
        $decrypted = $cryptoService->decryptEnvelope($content);
        $data = json_decode($decrypted, true);
        $this->assertEquals('Alpha Clinic', $data['tenant']['name']);
        $this->assertCount(1, $data['branches']);
    }

    public function test_expired_tenant_can_still_export_data(): void
    {
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Expired Clinic', 'slug' => 'expired', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Alex', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);
        TenantContext::set($ctx);

        // Starter plan excludes data_export even if entitlement flag is passed (commit 902b8c1 policy)
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'starter',
            entitlements: ['data_export' => true]
        ));

        $exportAuth = app(DataExportAuthorization::class);
        $this->assertFalse($exportAuth->canRequestExport($admin, (int) $tenant->id));

        // Mock expired Pro subscription: Expired Pro/Enterprise tenants preserve portability export
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'clinic-pro',
            entitlements: ['data_export' => true]
        ));

        $this->assertTrue($exportAuth->canRequestExport($admin, (int) $tenant->id));

        $exportService = app(TenantDataExport::class);
        $export = $exportService->requestExport($admin, $ctx);
        $exportService->processExport($export);

        $this->assertEquals('completed', $export->fresh()->status);
    }

    public function test_staff_cannot_request_data_export(): void
    {
        $tenant = Tenant::create(['name' => 'Alpha Clinic', 'slug' => 'alpha', 'status' => 'active']);
        $staff = User::create(['first_name' => 'Sam', 'last_name' => 'Staff', 'role' => 'staff', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $staff, $membership);
        TenantContext::set($ctx);

        $exportAuth = app(DataExportAuthorization::class);
        $this->assertFalse($exportAuth->canRequestExport($staff, (int) $tenant->id));

        $exportService = app(TenantDataExport::class);
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Unauthorized data export request. Export denied (fail-closed).');

        $exportService->requestExport($staff, $ctx);
    }
}
