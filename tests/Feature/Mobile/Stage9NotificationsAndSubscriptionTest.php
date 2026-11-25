<?php

declare(strict_types=1);

namespace Tests\Feature\Mobile;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\ExternalIdentity;
use App\Models\Notification;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class Stage9NotificationsAndSubscriptionTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Branch $branchA1;
    private Branch $branchA2;
    private TenantSubscription $subscriptionA;
    private User $ownerA;
    private User $adminA;
    private User $branchAdminA;
    private User $doctorA;
    private User $staffA;
    private User $assistantA;

    private Tenant $tenantB;
    private Branch $branchB;
    private User $ownerB;

    private function makeUser(
        string $first,
        string $last,
        string $role,
        string $emailPrefix,
        bool $isPlatformOperator = false
    ): User {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'central-sso-only',
            'is_platform_operator' => $isPlatformOperator,
        ]);
        $u->setEmailAddress($emailPrefix . '.' . uniqid() . '@dentra-test.ph');
        $u->save();

        return $u;
    }

    protected function setUp(): void
    {
        parent::setUp();

        // Tenant A (Pro Plan, 2 Branches)
        $this->tenantA = Tenant::create([
            'name' => 'Apex Dental Manila',
            'slug' => 'apex-s9-' . uniqid(),
            'xoftware_org_id' => 'org-s9-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->subscriptionA = TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'entitlements' => [
                'max_users' => 15,
                'max_doctors' => 5,
                'max_branches' => 5,
            ],
            'subscription_version' => 1,
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Flagship',
            'slug' => 'makati-flagship-s9',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite',
            'slug' => 'bgc-satellite-s9',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // org_owner
        $this->ownerA = $this->makeUser('Victoria', 'Dominguez', 'admin', 's9.owner.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'role' => 'org_owner',
            'staff_category' => 'clinic_owner',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->ownerA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // admin
        $this->adminA = $this->makeUser('Carlo', 'Mendoza', 'admin', 's9.admin.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminA->id,
            'role' => 'admin',
            'staff_category' => 'clinic_manager',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->adminA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // branch_admin
        $this->branchAdminA = $this->makeUser('Bea', 'Navarro', 'admin', 's9.branchadmin.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->branchAdminA->id,
            'role' => 'branch_admin',
            'staff_category' => 'branch_admin',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->branchAdminA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // doctor
        $this->doctorA = $this->makeUser('Elena', 'Lim', 'doctor', 's9.doc.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'license_number' => 'PRC-991122',
            'specialization' => 'Orthodontics',
            'primary_branch_id' => $this->branchA1->id,
            'expires_at' => now()->addDays(365),
            'queue_status' => 'available',
        ]);

        // staff (reception)
        $this->staffA = $this->makeUser('Anna', 'Reyes', 'staff', 's9.staff.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // dental_assistant (staff category)
        $this->assistantA = $this->makeUser('Lea', 'Soriano', 'staff', 's9.assistant.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->assistantA->id,
            'role' => 'staff',
            'staff_category' => 'dental_assistant',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->assistantA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Tenant B (Competitor Clinic)
        $this->tenantB = Tenant::create([
            'name' => 'Summit Dental Oasis',
            'slug' => 'summit-s9-' . uniqid(),
            'xoftware_org_id' => 'org-s9-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['max_users' => 10, 'max_doctors' => 3, 'max_branches' => 1],
            'subscription_version' => 1,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Quezon City Main',
            'slug' => 'qc-main-s9',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->ownerB = $this->makeUser('Bernardo', 'Santos', 'admin', 's9.owner.b');
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->ownerB->id,
            'role' => 'org_owner',
            'primary_branch_id' => $this->branchB->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->ownerB->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);
    }

    public function test_notifications_index_returns_empty_and_no_store_headers_when_no_rows_exist(): void
    {
        $response = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->getJson('/app/notifications');

        $response->assertOk()
            ->assertExactJson([
                'unread_count' => 0,
                'items' => [],
                'has_more' => false,
            ]);

        $cacheControl = (string) $response->headers->get('Cache-Control');
        $this->assertStringContainsString('no-store', $cacheControl);
        $this->assertStringContainsString('private', $cacheControl);
    }

    public function test_notifications_index_scopes_by_tenant_user_branch_and_sanitizes_action_urls(): void
    {
        // Included: own tenant, own user, matching branch, safe internal /app/... URL
        $ownBranchNotif = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'appointment.confirmed',
            'reference_type' => 'appointment',
            'reference_id' => 101,
            'data' => [
                'branch_id' => $this->branchA1->id,
                'title' => 'Appointment Confirmed',
                'body' => 'Patient confirmed 10:00 AM slot.',
                'severity' => 'success',
                'action_url' => '/app/calendar?date=2026-11-20',
            ],
            'read_at' => null,
        ]);

        // Included: own tenant, own user, tenant-wide (null branch_id), external action_url MUST sanitize to null
        $tenantWideExternalUrl = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'billing.alert',
            'reference_type' => 'invoice',
            'reference_id' => 202,
            'data' => [
                'title' => 'External URL Sanitization Check',
                'body' => 'Should strip phishing redirect.',
                'severity' => 'warning',
                'action_url' => 'https://evil.example/phish',
            ],
            'read_at' => null,
        ]);

        // Included (read): protocol-relative URL MUST also sanitize to null
        $protocolRelativeUrl = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'system.notice',
            'data' => [
                'branch_id' => $this->branchA1->id,
                'title' => 'Read Notice',
                'body' => 'Already read.',
                'severity' => 'info',
                'action_url' => '//evil.example/steal',
            ],
            'read_at' => now()->subHour(),
        ]);

        // Excluded: same tenant, own user, DIFFERENT branch
        Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'appointment.confirmed',
            'data' => [
                'branch_id' => $this->branchA2->id,
                'title' => 'BGC Branch Only Alert',
                'body' => 'Must not appear in Makati branch.',
            ],
            'read_at' => null,
        ]);

        // Excluded: same tenant, same branch, OTHER user
        Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'type' => 'queue.assigned',
            'data' => [
                'branch_id' => $this->branchA1->id,
                'title' => 'Staff Private Alert',
                'body' => 'Belongs to staffA only.',
            ],
            'read_at' => null,
        ]);

        // Excluded: OTHER tenant, even if user_id matches ownerA or ownerB
        Notification::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->ownerA->id,
            'type' => 'tenant_b.alert',
            'data' => [
                'title' => 'Tenant B Leak Attempt',
                'body' => 'Must never cross tenant boundary.',
            ],
            'read_at' => null,
        ]);

        $response = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->getJson('/app/notifications');

        $response->assertOk();
        $cacheControl = (string) $response->headers->get('Cache-Control');
        $this->assertStringContainsString('no-store', $cacheControl);
        $this->assertStringContainsString('private', $cacheControl);

        $payload = $response->json();
        $this->assertSame(2, $payload['unread_count']);
        $this->assertFalse($payload['has_more']);
        $this->assertCount(3, $payload['items']);

        $itemsById = collect($payload['items'])->keyBy('id');
        $this->assertTrue($itemsById->has($ownBranchNotif->id));
        $this->assertTrue($itemsById->has($tenantWideExternalUrl->id));
        $this->assertTrue($itemsById->has($protocolRelativeUrl->id));

        $this->assertSame('/app/calendar?date=2026-11-20', $itemsById[$ownBranchNotif->id]['action_url']);
        $this->assertNull($itemsById[$tenantWideExternalUrl->id]['action_url']);
        $this->assertNull($itemsById[$protocolRelativeUrl->id]['action_url']);

        // Shared Inertia unreadNotificationsCount matches scoped count (2)
        $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/home')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('unreadNotificationsCount', 2)
            );
    }

    public function test_notifications_endpoints_block_platform_operator_with_403(): void
    {
        $platformAdmin = $this->makeUser('Platform', 'Operator', 'system', 's9.sysadmin', isPlatformOperator: true);
        ExternalIdentity::create([
            'user_id' => $platformAdmin->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_s9_superadmin_' . uniqid(),
            'status' => 'active',
            'linked_at' => now(),
        ]);

        // Even with a membership/session, platform operator must receive 403
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $platformAdmin->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $platformAdmin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $notif = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'clinic.alert',
            'data' => ['title' => 'Clinic Only'],
        ]);

        $session = [
            'active_tenant_id' => $this->tenantA->id,
            'active_branch_id' => $this->branchA1->id,
        ];

        $this->actingAs($platformAdmin)->withSession($session)
            ->getJson('/app/notifications')
            ->assertStatus(403);

        $this->actingAs($platformAdmin)->withSession($session)
            ->postJson("/app/notifications/{$notif->id}/read")
            ->assertStatus(403);

        $this->actingAs($platformAdmin)->withSession($session)
            ->postJson('/app/notifications/read-all')
            ->assertStatus(403);
    }

    public function test_mark_read_updates_own_row_and_returns_404_for_other_user_tenant_or_branch(): void
    {
        $ownNotif1 = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'queue.update',
            'data' => ['branch_id' => $this->branchA1->id, 'title' => 'Own #1'],
            'read_at' => null,
        ]);

        $ownNotif2 = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'queue.update',
            'data' => ['title' => 'Own #2'],
            'read_at' => null,
        ]);

        $otherUserNotif = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'type' => 'queue.update',
            'data' => ['branch_id' => $this->branchA1->id, 'title' => 'Staff Notif'],
            'read_at' => null,
        ]);

        $otherTenantNotif = Notification::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->ownerB->id,
            'type' => 'queue.update',
            'data' => ['branch_id' => $this->branchB->id, 'title' => 'Tenant B Notif'],
            'read_at' => null,
        ]);

        $otherBranchNotif = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'queue.update',
            'data' => ['branch_id' => $this->branchA2->id, 'title' => 'Branch A2 Notif'],
            'read_at' => null,
        ]);

        $session = [
            'active_tenant_id' => $this->tenantA->id,
            'active_branch_id' => $this->branchA1->id,
        ];

        // 1. Mark own notification read -> 200 & unread_count decrements from 2 to 1
        $okResp = $this->actingAs($this->ownerA)->withSession($session)
            ->postJson("/app/notifications/{$ownNotif1->id}/read");

        $okResp->assertOk()
            ->assertJsonPath('id', $ownNotif1->id)
            ->assertJsonPath('unread_count', 1);
        $this->assertNotNull($okResp->json('read_at'));
        $this->assertNotNull($ownNotif1->fresh()->read_at);
        $this->assertNull($ownNotif2->fresh()->read_at);

        // 2. Another user's notification in same tenant -> 404 (never mutated)
        $this->actingAs($this->ownerA)->withSession($session)
            ->postJson("/app/notifications/{$otherUserNotif->id}/read")
            ->assertStatus(404);
        $this->assertNull($otherUserNotif->fresh()->read_at);

        // 3. Another tenant's notification -> 404 (never mutated)
        $this->actingAs($this->ownerA)->withSession($session)
            ->postJson("/app/notifications/{$otherTenantNotif->id}/read")
            ->assertStatus(404);
        $this->assertNull($otherTenantNotif->fresh()->read_at);

        // 4. Another branch's notification -> 404 (never mutated)
        $this->actingAs($this->ownerA)->withSession($session)
            ->postJson("/app/notifications/{$otherBranchNotif->id}/read")
            ->assertStatus(404);
        $this->assertNull($otherBranchNotif->fresh()->read_at);

        // 5. Non-numeric ID -> 404
        $this->actingAs($this->ownerA)->withSession($session)
            ->postJson('/app/notifications/not-a-number/read')
            ->assertStatus(404);
    }

    public function test_mark_all_read_updates_only_own_tenant_user_and_branch_unread_rows(): void
    {
        $own1 = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'n1',
            'data' => ['branch_id' => $this->branchA1->id, 'title' => 'Own Branch 1'],
            'read_at' => null,
        ]);
        $own2 = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'n2',
            'data' => ['title' => 'Own Tenant-Wide'],
            'read_at' => null,
        ]);
        $ownOtherBranch = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'type' => 'n3',
            'data' => ['branch_id' => $this->branchA2->id, 'title' => 'Own Branch 2'],
            'read_at' => null,
        ]);
        $otherUser = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'type' => 'n4',
            'data' => ['branch_id' => $this->branchA1->id, 'title' => 'Staff Unread'],
            'read_at' => null,
        ]);
        $otherTenant = Notification::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->ownerA->id,
            'type' => 'n5',
            'data' => ['title' => 'Other Tenant Unread'],
            'read_at' => null,
        ]);

        $response = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->postJson('/app/notifications/read-all');

        $response->assertOk()
            ->assertExactJson([
                'unread_count' => 0,
                'updated' => 2,
            ]);

        $this->assertNotNull($own1->fresh()->read_at);
        $this->assertNotNull($own2->fresh()->read_at);
        $this->assertNull($ownOtherBranch->fresh()->read_at);
        $this->assertNull($otherUser->fresh()->read_at);
        $this->assertNull($otherTenant->fresh()->read_at);
    }

    public function test_subscription_summary_populated_for_org_owner_and_admin_with_real_days_and_seats(): void
    {
        // Create 1 valid pending invitation (counts toward reserved_seats) and 1 expired invitation (must NOT count)
        $validInvite = new WorkforceInvitation([
            'tenant_id' => $this->tenantA->id,
            'invited_by_user_id' => $this->ownerA->id,
            'first_name' => 'Pending',
            'last_name' => 'Clinician',
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'branch_ids' => [$this->branchA1->id],
            'primary_branch_id' => $this->branchA1->id,
            'token_hash' => hash('sha256', Str::random(40)),
            'status' => 'pending',
            'expires_at' => now()->addDays(5),
        ]);
        $validInvite->setEmailAddress('pending.valid.' . uniqid() . '@dentra-test.ph');
        $validInvite->save();

        $expiredInvite = new WorkforceInvitation([
            'tenant_id' => $this->tenantA->id,
            'invited_by_user_id' => $this->ownerA->id,
            'first_name' => 'Expired',
            'last_name' => 'Invite',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$this->branchA1->id],
            'primary_branch_id' => $this->branchA1->id,
            'token_hash' => hash('sha256', Str::random(40)),
            'status' => 'pending',
            'expires_at' => now()->subDay(),
        ]);
        $expiredInvite->setEmailAddress('pending.expired.' . uniqid() . '@dentra-test.ph');
        $expiredInvite->save();

        $expectedUsedSeats = TenantMembership::where('tenant_id', $this->tenantA->id)
            ->where('status', 'active')
            ->count();
        $this->assertSame(6, $expectedUsedSeats);

        $expectedDays = max(
            0,
            (int) CarbonImmutable::now('Asia/Manila')->startOfDay()->diffInDays(
                CarbonImmutable::instance($this->subscriptionA->expires_at)->setTimezone('Asia/Manila')->startOfDay(),
                false
            )
        );

        foreach ([$this->ownerA, $this->adminA] as $authorizedUser) {
            $this->actingAs($authorizedUser)
                ->withSession([
                    'active_tenant_id' => $this->tenantA->id,
                    'active_branch_id' => $this->branchA1->id,
                ])
                ->get('/app/home')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('subscriptionSummary.plan_code', 'dentra_pro')
                    ->where('subscriptionSummary.plan_label', 'Pro Plan')
                    ->where('subscriptionSummary.status', 'active')
                    ->where('subscriptionSummary.days_remaining', $expectedDays)
                    ->where('subscriptionSummary.used_seats', $expectedUsedSeats)
                    ->where('subscriptionSummary.reserved_seats', $expectedUsedSeats + 1)
                    ->where('subscriptionSummary.max_seats', 15)
                    ->where('subscriptionSummary.can_renew', true)
                    ->where('subscriptionSummary.upgrade_route', '/app/admin/preferences')
                    ->whereNot('subscriptionSummary.expires_at', null)
                    ->whereNot('subscriptionSummary.renewal_date_label', null)
                );
        }
    }

    public function test_subscription_summary_handles_null_expires_at_and_distinguishes_all_lifecycle_states(): void
    {
        $session = [
            'active_tenant_id' => $this->tenantA->id,
            'active_branch_id' => $this->branchA1->id,
        ];

        // 1. Active with null expires_at -> days_remaining MUST be strictly null (zero invented days)
        $this->subscriptionA->update([
            'status' => SubscriptionState::ACTIVE,
            'expires_at' => null,
            'grace_period_ends_at' => null,
        ]);

        $this->actingAs($this->ownerA)->withSession($session)
            ->get('/app/home')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('subscriptionSummary.status', 'active')
                ->where('subscriptionSummary.days_remaining', null)
                ->where('subscriptionSummary.expires_at', null)
                ->where('subscriptionSummary.renewal_date_label', null)
            );

        // 2. Trial
        $trialExpires = now()->addDays(10);
        $this->subscriptionA->update([
            'plan_code' => 'trial',
            'status' => SubscriptionState::TRIAL,
            'expires_at' => $trialExpires,
            'grace_period_ends_at' => null,
        ]);

        $expectedTrialDays = max(
            0,
            (int) CarbonImmutable::now('Asia/Manila')->startOfDay()->diffInDays(
                CarbonImmutable::instance($trialExpires)->setTimezone('Asia/Manila')->startOfDay(),
                false
            )
        );

        $this->actingAs($this->ownerA)->withSession($session)
            ->get('/app/home')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('subscriptionSummary.status', 'trial')
                ->where('subscriptionSummary.plan_label', 'Trial Plan (Unpaid)')
                ->where('subscriptionSummary.days_remaining', $expectedTrialDays)
            );

        // 3. Grace period (expired past expires_at, future grace_period_ends_at)
        $graceEnds = now()->addDays(4);
        $this->subscriptionA->update([
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'expires_at' => now()->subDay(),
            'grace_period_ends_at' => $graceEnds,
        ]);

        $expectedGraceDays = max(
            0,
            (int) CarbonImmutable::now('Asia/Manila')->startOfDay()->diffInDays(
                CarbonImmutable::instance($graceEnds)->setTimezone('Asia/Manila')->startOfDay(),
                false
            )
        );

        $this->actingAs($this->ownerA)->withSession($session)
            ->get('/app/home')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('subscriptionSummary.status', 'grace_period')
                ->where('subscriptionSummary.days_remaining', $expectedGraceDays)
            );

        // 4. Expired
        $this->subscriptionA->update([
            'status' => SubscriptionState::EXPIRED,
            'expires_at' => now()->subDays(3),
            'grace_period_ends_at' => null,
        ]);

        $this->actingAs($this->ownerA)->withSession($session)
            ->get('/app/home')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('subscriptionSummary.status', 'expired')
                ->where('subscriptionSummary.days_remaining', 0)
            );

        // 5. Suspended
        $this->subscriptionA->update([
            'status' => SubscriptionState::SUSPENDED,
            'expires_at' => now()->addDays(15),
            'grace_period_ends_at' => null,
        ]);

        $this->actingAs($this->ownerA)->withSession($session)
            ->get('/app/home')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('subscriptionSummary.status', 'suspended')
            );
    }

    public function test_subscription_summary_is_strictly_null_for_staff_assistant_doctor_and_branch_admin(): void
    {
        $session = [
            'active_tenant_id' => $this->tenantA->id,
            'active_branch_id' => $this->branchA1->id,
        ];

        $nonBillingUsers = [
            'staff' => $this->staffA,
            'dental_assistant' => $this->assistantA,
            'doctor' => $this->doctorA,
            'branch_admin' => $this->branchAdminA,
        ];

        foreach ($nonBillingUsers as $label => $user) {
            $this->actingAs($user)
                ->withSession($session)
                ->get('/app/home')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('subscriptionSummary', null)
                );
        }
    }

    public function test_home_request_memoizes_tenant_subscriptions_queries_to_at_most_two(): void
    {
        DB::flushQueryLog();
        DB::enableQueryLog();

        $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/home')
            ->assertOk();

        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $subscriptionQueries = array_values(array_filter(
            $queries,
            static fn (array $entry): bool => str_contains(strtolower((string) ($entry['query'] ?? '')), 'tenant_subscriptions')
        ));

        $this->assertGreaterThanOrEqual(1, count($subscriptionQueries));
        $this->assertLessThanOrEqual(
            2,
            count($subscriptionQueries),
            'Expected <= 2 tenant_subscriptions queries on GET /app/home after request memoization, got ' . count($subscriptionQueries)
        );
    }
}
