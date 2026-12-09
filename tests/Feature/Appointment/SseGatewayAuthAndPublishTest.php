<?php

namespace Tests\Feature\Appointment;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Realtime\Services\RedisPubSubPublisher;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Tests\TestCase;

class SseGatewayAuthAndPublishTest extends TestCase
{
    use DatabaseTransactions;

    private Tenant $tenant;

    private Branch $branch;

    private User $staff;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'SSE Gateway Dental',
            'slug' => 'sse-gw-'.Str::random(6),
            'status' => 'active',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main',
            'slug' => 'main-'.Str::random(5),
            'status' => 'active',
        ]);

        $this->staff = User::create([
            'first_name' => 'Staff',
            'last_name' => 'SSE',
            'email' => 'staff.sse.'.Str::random(5).'@example.test',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('Secret1234!'),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
    }

    private function gatewaySecret(): string
    {
        return hash_hmac('sha256', 'dentra-sse-gateway', (string) config('app.key'));
    }

    public function test_internal_sse_authorize_endpoints_fail_closed_without_valid_secret(): void
    {
        $this->getJson('/internal/sse/authorize/runtime')->assertStatus(403);
        $this->actingAs($this->staff)->getJson('/internal/sse/authorize/calendar')->assertStatus(403);

        $this->withHeaders(['X-Sse-Gateway-Secret' => 'wrong-secret'])
            ->getJson('/internal/sse/authorize/runtime')
            ->assertStatus(403);
        $this->actingAs($this->staff)
            ->withHeaders(['X-Sse-Gateway-Secret' => 'wrong-secret'])
            ->getJson('/internal/sse/authorize/calendar')
            ->assertStatus(403);

        config()->set('services.sse.gateway_secret', 'explicit-prod-sse-secret');
        auth()->logout();
        $this->withHeaders(['X-Sse-Gateway-Secret' => $this->gatewaySecret()])
            ->getJson('/internal/sse/authorize/runtime')
            ->assertStatus(403);
        $this->withHeaders(['X-Sse-Gateway-Secret' => 'explicit-prod-sse-secret'])
            ->getJson('/internal/sse/authorize/runtime')
            ->assertStatus(401);
        config()->set('services.sse.gateway_secret', '');
    }

    public function test_internal_sse_authorize_validates_session_and_returns_non_blocking_json_context(): void
    {
        $headers = ['X-Sse-Gateway-Secret' => $this->gatewaySecret()];

        $this->withHeaders($headers)->getJson('/internal/sse/authorize/runtime')->assertStatus(401);
        $this->withHeaders($headers)->getJson('/internal/sse/authorize/calendar')->assertStatus(401);

        $session = [
            'active_tenant_id' => $this->tenant->id,
            'active_tenant_slug' => $this->tenant->slug,
            'active_branch_id' => $this->branch->id,
        ];

        $this->actingAs($this->staff)->withSession($session)->withHeaders($headers)
            ->getJson('/internal/sse/authorize/runtime')
            ->assertOk()
            ->assertJson([
                'authorized' => true,
                'stream_type' => 'runtime',
                'tenant_id' => $this->tenant->id,
                'user_id' => $this->staff->id,
            ]);

        $this->actingAs($this->staff)->withSession($session)->withHeaders($headers)
            ->getJson('/internal/sse/authorize/calendar')
            ->assertOk()
            ->assertJson([
                'authorized' => true,
                'stream_type' => 'calendar',
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'user_id' => $this->staff->id,
            ]);
    }

    public function test_calendar_change_publisher_records_outbox_row_safely_even_if_redis_pubsub_unavailable(): void
    {
        $id = app(CalendarChangePublisher::class)->record(
            tenantId: $this->tenant->id,
            branchId: $this->branch->id,
            changeType: CalendarChangePublisher::CREATED,
            appointmentId: 99,
            revision: 1
        );

        $this->assertGreaterThan(0, $id);
        $this->assertDatabaseHas('calendar_change_events', [
            'id' => $id,
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'change_type' => CalendarChangePublisher::CREATED,
        ]);

        // Direct publish helper never throws even if Redis fails in isolated test runs
        Redis::shouldReceive('connection')->andThrow(new \RuntimeException('Redis offline'));
        RedisPubSubPublisher::publish('dentra:test', ['ok' => true]);
        $this->addToAssertionCount(1);
    }
}
