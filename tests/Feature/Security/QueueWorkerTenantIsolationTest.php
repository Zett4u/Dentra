<?php

namespace Tests\Feature\Security;

use App\Context\TenantContext;
use App\Jobs\Concerns\ReResolvesTenantState;
use App\Jobs\Contracts\TenantAwareJobInterface;
use App\Jobs\Middleware\ReResolveTenantStateMiddleware;
use App\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use RuntimeException;
use Tests\TestCase;

class TestTenantWorkerJob implements TenantAwareJobInterface
{
    use ReResolvesTenantState;

    public bool $executed = false;
    public ?string $resolvedRole = null;

    public function __construct(int $tenantId)
    {
        $this->tenantId = $tenantId;
    }

    public function handle(): void
    {
        $this->runInTenantContext(function (TenantContext $context) {
            $this->executed = true;
            $this->resolvedRole = $context->getRole();
        });
    }
}

class QueueWorkerTenantIsolationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $activeTenant;
    private Tenant $closedTenant;

    protected function setUp(): void
    {
        parent::setUp();

        $this->activeTenant = Tenant::create([
            'name' => 'Worker Isolation Active Tenant',
            'slug' => 'worker-active',
            'status' => 'active',
        ]);

        $this->closedTenant = Tenant::create([
            'name' => 'Worker Isolation Closed Tenant',
            'slug' => 'worker-closed',
            'status' => 'closed',
        ]);
    }

    public function test_worker_re_resolves_tenant_from_mysql_and_cleans_up_context(): void
    {
        $this->assertNull(TenantContext::current());

        $job = new TestTenantWorkerJob($this->activeTenant->id);
        $job->handle();

        $this->assertTrue($job->executed);
        $this->assertEquals('system', $job->resolvedRole);

        // Crucial: TenantContext must be flushed upon completion
        $this->assertNull(TenantContext::current(), 'TenantContext must be cleared after worker completes.');
    }

    public function test_worker_fails_closed_when_tenant_is_closed(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("Tenant {$this->closedTenant->id} is closed.");

        $job = new TestTenantWorkerJob($this->closedTenant->id);
        $job->handle();
    }

    public function test_worker_fails_closed_when_tenant_does_not_exist(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Tenant 999999 not found.');

        $job = new TestTenantWorkerJob(999999);
        $job->handle();
    }

    public function test_job_middleware_re_resolves_tenant_and_guarantees_cleanup(): void
    {
        $middleware = new ReResolveTenantStateMiddleware;
        $job = new TestTenantWorkerJob($this->activeTenant->id);

        $executed = false;
        $middleware->handle($job, function ($j) use (&$executed) {
            $executed = true;
            $current = TenantContext::current();
            $this->assertNotNull($current);
            $this->assertEquals($this->activeTenant->id, $current->getTenantId());
        });

        $this->assertTrue($executed);
        $this->assertNull(TenantContext::current(), 'Middleware must flush context in finally block.');
    }
}
