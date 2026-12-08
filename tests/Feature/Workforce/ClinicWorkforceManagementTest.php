<?php

namespace Tests\Feature\Workforce;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\Visit;
use App\Models\WorkforceInvitation;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ClinicWorkforceManagementTest extends TestCase
{
    use RefreshDatabase;

    private function createProClinicFixture(): array
    {
        $tenant = Tenant::create([
            'name' => 'Metro Manila Dental Group',
            'slug' => 'metro-manila-dental-'.uniqid(),
            'xoftware_org_id' => 'org-uuid-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => [
                'max_users' => 15,
                'max_doctors' => 5,
                'max_branches' => 5,
            ],
            'subscription_version' => 1,
        ]);

        $mainBranch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Makati Main Branch',
            'slug' => 'makati-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => 'Mon–Sat • 9:00 AM – 6:00 PM',
        ]);

        $owner = new User([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'central-sso-only',
        ]);
        $owner->setEmailAddress('owner.victoria.'.uniqid().'@metrodental.ph');
        $owner->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'staff_category' => 'clinic_owner',
            'primary_branch_id' => $mainBranch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $mainBranch->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        return compact('tenant', 'mainBranch', 'owner');
    }

    public function test_scenario_a_first_clinic_setup_branch_creation_and_invitation_lifecycle(): void
    {
        Queue::fake();
        $fx = $this->createProClinicFixture();
        $tenant = $fx['tenant'];
        $mainBranch = $fx['mainBranch'];
        $owner = $fx['owner'];

        $this->flushSession();
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $mainBranch->id,
        ]);

        // 1. Create a second operational branch
        $branchRes = $this->postJson('/app/foundation/branches', [
            'name' => 'BGC High Street Branch',
            'slug' => 'bgc-high-street',
            'address' => 'Bonifacio High Street, Taguig',
            'phone' => '+63 2 8888 9999',
            'reply_to_email' => 'bgc.desk@metrodental.ph',
            'operating_hours' => 'Mon–Sun • 10:00 AM – 7:00 PM',
        ]);
        $branchRes->assertOk()->assertJsonPath('success', true);
        $bgcBranchId = (int) $branchRes->json('branch.id');

        // 2. Invite a doctor and a receptionist
        $docInviteRes = $this->postJson('/app/foundation/invitations', [
            'email' => 'dr.miguel.santos@metrodental.ph',
            'first_name' => 'Miguel',
            'last_name' => 'Santos',
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'branch_ids' => [$mainBranch->id, $bgcBranchId],
            'primary_branch_id' => $mainBranch->id,
            'license_number' => 'PRC-DENT-004512',
            'specialization' => 'Orthodontics',
        ]);
        $docInviteRes->assertCreated()->assertJsonPath('success', true);
        $docToken = (string) $docInviteRes->json('invitation_token');
        $docInvitationId = (int) $docInviteRes->json('invitation.id');

        // Assert transactional invitation email delivery record created
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $tenant->id,
            'event_type' => 'workforce.invitation',
            'resource_type' => 'workforce_invitation',
            'resource_id' => $docInvitationId,
        ]);

        // 3. Resend invitation rotates token
        $resendRes = $this->postJson("/app/foundation/invitations/{$docInvitationId}/resend");
        $resendRes->assertOk();
        $rotatedToken = (string) $resendRes->json('invitation_token');
        $this->assertNotSame($docToken, $rotatedToken);

        // Old token is no longer valid
        $this->getJson("/invitations/workforce/{$docToken}")->assertStatus(404);
        // New token is valid
        $this->getJson("/invitations/workforce/{$rotatedToken}")
            ->assertOk()
            ->assertJsonPath('valid', true)
            ->assertJsonPath('role', 'doctor');

        // 4. Wrong email user cannot claim the invitation token
        $wrongUser = new User([
            'first_name' => 'Intruder',
            'last_name' => 'User',
            'role' => 'staff',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $wrongUser->setEmailAddress('wrong.person@example.com');
        $wrongUser->save();

        $this->flushSession();
        $this->actingAs($wrongUser)
            ->postJson("/invitations/workforce/{$rotatedToken}/accept")
            ->assertStatus(403);

        // 5. Matching Central user accepts invitation
        $doctorUser = new User([
            'first_name' => 'Miguel',
            'last_name' => 'Santos',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $doctorUser->setEmailAddress('dr.miguel.santos@metrodental.ph');
        $doctorUser->save();

        $this->flushSession();
        $acceptRes = $this->actingAs($doctorUser)
            ->postJson("/invitations/workforce/{$rotatedToken}/accept");
        $acceptRes->assertOk()->assertJsonPath('role', 'doctor');

        // Single-use token cannot be reused
        $this->actingAs($doctorUser)
            ->postJson("/invitations/workforce/{$rotatedToken}/accept")
            ->assertStatus(422);
    }

    public function test_scenario_b_doctor_unverified_restrictions_prc_verification_schedule_and_leave(): void
    {
        $fx = $this->createProClinicFixture();
        $tenant = $fx['tenant'];
        $mainBranch = $fx['mainBranch'];
        $owner = $fx['owner'];

        $doctor = new User([
            'first_name' => 'Elena',
            'last_name' => 'Reyes',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $doctor->setEmailAddress('dr.elena@metrodental.ph');
        $doctor->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'primary_branch_id' => $mainBranch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $mainBranch->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'primary_branch_id' => $mainBranch->id,
            'license_number' => null,
            'specialization' => 'Endodontics',
            'verification_status' => DentistProfile::STATUS_UNVERIFIED,
            'can_prescribe' => false,
            'can_supervise' => false,
        ]);

        $docMem = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $doctor->id)->firstOrFail();
        $resolver = app(CapabilityResolver::class);
        $tenantCtx = TenantContext::fromMembership($tenant, $doctor, $docMem);

        // 1. Unverified doctor has ZERO clinical charting/signing capabilities
        $this->assertFalse($resolver->can($doctor, 'clinical_records.write', $tenantCtx));
        $this->assertFalse($resolver->can($doctor, 'odontogram.write', $tenantCtx));
        $this->assertFalse($resolver->can($doctor, 'visits.complete', $tenantCtx));

        // 2. Doctor cannot self-verify or edit their own PRC credentials
        $this->actingAs($doctor)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $mainBranch->id,
        ]);
        $this->postJson("/app/foundation/dentists/{$doctor->id}/verify")->assertStatus(403);
        $this->postJson("/app/foundation/dentists/{$doctor->id}/credentials", [
            'license_number' => 'PRC-SELF-999',
        ])->assertStatus(403);

        // 3. Owner updates PRC license, chair assignment, payment collection flag, and leave dates
        $leaveDate = Carbon::tomorrow('Asia/Manila')->format('Y-m-d');
        $this->flushSession();
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $mainBranch->id,
        ]);

        $credRes = $this->postJson("/app/foundation/dentists/{$doctor->id}/credentials", [
            'license_number' => 'PRC-DENT-008812',
            'specialization' => 'Endodontics & Microsurgery',
            'chair_assignment' => 'Operatory Chair 3',
            'can_collect_payments' => true,
            'can_prescribe' => true,
            'can_supervise' => true,
            'leave_dates' => [$leaveDate],
        ]);
        $credRes->assertOk();

        // Still unverified until explicit verify call
        $this->assertFalse($profile->fresh()->isVerified());

        // 4. Owner explicitly verifies PRC standing
        $this->postJson("/app/foundation/dentists/{$doctor->id}/verify")
            ->assertOk();

        $this->assertTrue($profile->fresh()->isVerified());
        $this->assertTrue($resolver->can($doctor, 'clinical_records.write', $tenantCtx));
        $this->assertTrue($resolver->can($doctor, 'odontogram.write', $tenantCtx));
        $this->assertTrue($resolver->can($doctor, 'billing.write', $tenantCtx));

        // 5. Owner configures weekly schedule and verifies leave date blocks availability
        $this->postJson("/app/foundation/dentists/{$doctor->id}/schedule", [
            'branch_id' => $mainBranch->id,
            'mon_working' => true, 'mon_start' => '09:00', 'mon_end' => '17:00',
            'tue_working' => true, 'tue_start' => '09:00', 'tue_end' => '17:00',
            'wed_working' => true, 'wed_start' => '09:00', 'wed_end' => '17:00',
            'thu_working' => true, 'thu_start' => '09:00', 'thu_end' => '17:00',
            'fri_working' => true, 'fri_start' => '09:00', 'fri_end' => '17:00',
            'sat_working' => true, 'sat_start' => '09:00', 'sat_end' => '17:00',
            'sun_working' => true, 'sun_start' => '09:00', 'sun_end' => '17:00',
            'slot_duration_minutes' => 30,
            'leave_dates' => [$leaveDate],
        ])->assertOk();

        TenantContext::set($tenantCtx);
        $availability = app(DentistAvailabilityService::class)->getAvailableSlots(
            $tenant->id,
            $mainBranch->id,
            $doctor->id,
            $leaveDate
        );
        $this->assertFalse($availability['is_working_day']);
        $this->assertSame('on_leave', $availability['reason']);
    }

    public function test_scenario_c_multi_branch_isolation_branch_switching_and_immediate_access_loss(): void
    {
        $fx = $this->createProClinicFixture();
        $tenant = $fx['tenant'];
        $branch1 = $fx['mainBranch'];
        $owner = $fx['owner'];

        $branch2 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Quezon City Branch',
            'slug' => 'qc-branch',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // Receptionist assigned ONLY to Branch 1
        $receptionist = new User([
            'first_name' => 'Camille',
            'last_name' => 'Lopez',
            'role' => 'staff',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $receptionist->setEmailAddress('camille.lopez@metrodental.ph');
        $receptionist->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $receptionist->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'primary_branch_id' => $branch1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $receptionist->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Receptionist cannot switch to Branch 2
        $this->actingAs($receptionist)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->postJson('/app/context/switch-branch', ['branch_id' => $branch2->id])
            ->assertStatus(403);

        // Owner assigns Receptionist to Branch 2
        $this->flushSession();
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);
        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $receptionist->id,
            'branch_id' => $branch2->id,
            'assigned' => true,
        ])->assertOk();

        // Receptionist can now switch to Branch 2 without logging out
        $this->flushSession();
        $this->actingAs($receptionist)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);
        $this->postJson('/app/context/switch-branch', ['branch_id' => $branch2->id])
            ->assertOk()
            ->assertJsonPath('active_branch_id', $branch2->id);
        $this->assertAuthenticatedAs($receptionist);

        // Owner unassigns Branch 2 from Receptionist
        $this->flushSession();
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);
        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $receptionist->id,
            'branch_id' => $branch2->id,
            'assigned' => false,
        ])->assertOk();

        // Receptionist immediately loses access to Branch 2 via header or switch
        $this->flushSession();
        $this->actingAs($receptionist)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch2->id])
            ->withHeader('X-Branch-Id', (string) $branch2->id)
            ->get('/app/patients')
            ->assertStatus(403);
    }

    public function test_scenario_d_permission_boundaries_dental_assistant_delegation_and_owner_protection(): void
    {
        $fx = $this->createProClinicFixture();
        $tenant = $fx['tenant'];
        $branch = $fx['mainBranch'];
        $owner = $fx['owner'];

        $admin = new User([
            'first_name' => 'Paolo',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $admin->setEmailAddress('paolo.admin@metrodental.ph');
        $admin->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'staff_category' => 'clinic_manager',
            'primary_branch_id' => $branch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // 1. Admin cannot suspend, revoke, or demote the Clinic Owner
        $this->actingAs($admin)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);
        $this->postJson("/app/foundation/members/{$owner->id}/suspend")->assertStatus(403);
        $this->postJson("/app/foundation/members/{$owner->id}/revoke")->assertStatus(403);
        $this->patchJson("/app/foundation/members/{$owner->id}", ['role' => 'staff'])->assertStatus(403);

        // 2. Admin cannot self-escalate to org_owner
        $this->patchJson("/app/foundation/members/{$admin->id}", ['role' => 'org_owner'])->assertStatus(403);

        // 3. Dental Assistant default restriction vs explicit delegation
        $assistant = new User([
            'first_name' => 'Joy',
            'last_name' => 'Assistant',
            'role' => 'staff',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $assistant->setEmailAddress('joy.assistant@metrodental.ph');
        $assistant->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $assistant->id,
            'role' => 'staff',
            'staff_category' => 'dental_assistant',
            'primary_branch_id' => $branch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $assistant->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $assistantMem = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $assistant->id)->firstOrFail();
        $resolver = app(CapabilityResolver::class);
        $assistantCtx = TenantContext::fromMembership($tenant, $assistant, $assistantMem);

        // By default, dental_assistant cannot create invoices
        $this->assertFalse($resolver->can($assistant, 'billing.write', $assistantCtx));

        // Admin delegates billing.write AND attempts to delegate clinical_records.write (which must be stripped)
        $this->patchJson("/app/foundation/members/{$assistant->id}", [
            'capability_overrides' => [
                'billing.write' => true,
                'clinical_records.write' => true,
                'odontogram.write' => true,
            ],
        ])->assertOk();

        // Delegable billing.write is granted, but clinical_records.write is NEVER granted to non-dentist
        $this->assertTrue($resolver->can($assistant, 'billing.write', $assistantCtx));
        $this->assertFalse($resolver->can($assistant, 'clinical_records.write', $assistantCtx));
        $this->assertFalse($resolver->can($assistant, 'odontogram.write', $assistantCtx));

        // 4. Clinic Owner without verified dentist standing cannot sign clinical records
        $ownerMem = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $owner->id)->firstOrFail();
        $ownerCtx = TenantContext::fromMembership($tenant, $owner, $ownerMem);
        $this->assertFalse($resolver->can($owner, 'clinical_records.write', $ownerCtx));
        $this->assertFalse($resolver->can($owner, 'odontogram.write', $ownerCtx));
    }

    public function test_scenario_e_existing_central_user_joining_second_clinic_without_duplicate_user(): void
    {
        $fxA = $this->createProClinicFixture();
        $clinicA = $fxA['tenant'];
        $branchA = $fxA['mainBranch'];

        $fxB = $this->createProClinicFixture();
        $clinicB = $fxB['tenant'];
        $branchB = $fxB['mainBranch'];
        $ownerB = $fxB['owner'];

        $sharedEmail = 'dr.shared.specialist@dentra.ph';
        $doctor = new User([
            'first_name' => 'Rafael',
            'last_name' => 'Villanueva',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $doctor->setEmailAddress($sharedEmail);
        $doctor->save();

        TenantMembership::create([
            'tenant_id' => $clinicA->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $clinicA->id,
            'branch_id' => $branchA->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // Clinic B invites the same email
        $this->actingAs($ownerB)->withSession([
            'active_tenant_id' => $clinicB->id,
            'active_branch_id' => $branchB->id,
        ]);
        $inviteRes = $this->postJson('/app/foundation/invitations', [
            'email' => $sharedEmail,
            'first_name' => 'Rafael',
            'last_name' => 'Villanueva',
            'role' => 'doctor',
            'branch_ids' => [$branchB->id],
        ])->assertCreated();

        $token = (string) $inviteRes->json('invitation_token');

        // Doctor accepts Clinic B invitation
        $this->flushSession();
        $this->actingAs($doctor)
            ->postJson("/invitations/workforce/{$token}/accept")
            ->assertOk();

        // Strictly ONE User record exists for this email, with TWO separate TenantMemberships
        $this->assertSame(1, User::where('email_lookup_hmac', WorkforceInvitation::computeEmailHmac($sharedEmail))->count());
        $this->assertSame(2, TenantMembership::where('user_id', $doctor->id)->where('status', 'active')->count());

        // Doctor can switch between Clinic A and Clinic B without logging out
        $this->actingAs($doctor)->withSession([
            'active_tenant_id' => $clinicB->id,
            'active_branch_id' => $branchB->id,
        ]);

        $this->postJson('/app/context/switch-tenant', ['tenant_id' => $clinicA->id])
            ->assertOk()
            ->assertJsonPath('active_tenant_id', $clinicA->id);

        $this->assertAuthenticatedAs($doctor);
    }

    public function test_scenario_f_starter_seat_and_branch_quotas_and_subscription_grace_restrictions(): void
    {
        $tenant = Tenant::create([
            'name' => 'Starter Dental Clinic',
            'slug' => 'starter-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $sub = TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'dentra_starter',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(2),
            'expires_at' => now()->addDays(28),
            'entitlements' => [
                'max_users' => 2,
                'max_doctors' => 1,
                'max_branches' => 1,
            ],
            'subscription_version' => 1,
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Starter Main Branch',
            'slug' => 'starter-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $owner = new User([
            'first_name' => 'Starter',
            'last_name' => 'Owner',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $owner->setEmailAddress('owner@starterclinic.ph');
        $owner->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);

        // 1. Starter clinic with max_branches = 1 cannot add a 2nd branch
        $this->postJson('/app/foundation/branches', [
            'name' => 'Unauthorized Second Branch',
        ])->assertStatus(422);

        // 2. Invite 1 doctor (uses 2nd of 2 seats and 1st of 1 doctor seat)
        $this->postJson('/app/foundation/invitations', [
            'email' => 'doc1@starterclinic.ph',
            'first_name' => 'Doc',
            'last_name' => 'One',
            'role' => 'doctor',
            'branch_ids' => [$branch->id],
        ])->assertCreated();

        // 3. Inviting a 3rd user is blocked because 1 active + 1 pending invitation reserves all 2 seats
        $this->postJson('/app/foundation/invitations', [
            'email' => 'staff2@starterclinic.ph',
            'first_name' => 'Staff',
            'last_name' => 'Two',
            'role' => 'staff',
            'branch_ids' => [$branch->id],
        ])->assertStatus(422);

        // 4. Transition subscription to GRACE_PERIOD — inviting new members is blocked
        $sub->update([
            'status' => SubscriptionState::GRACE_PERIOD,
            'entitlements' => ['max_users' => 10, 'max_doctors' => 5, 'max_branches' => 5],
        ]);

        $this->postJson('/app/foundation/invitations', [
            'email' => 'grace.invite@starterclinic.ph',
            'first_name' => 'Grace',
            'last_name' => 'Blocked',
            'role' => 'staff',
            'branch_ids' => [$branch->id],
        ])->assertStatus(403);
    }

    public function test_scenario_g_get_logout_never_terminates_session_while_post_logout_cleanly_terminates(): void
    {
        $fx = $this->createProClinicFixture();
        $owner = $fx['owner'];
        $tenant = $fx['tenant'];
        $branch = $fx['mainBranch'];

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);

        // 1. GET /logout must NOT terminate the session
        $getRes = $this->get('/logout');
        $getRes->assertRedirect(route('home'));
        $this->assertAuthenticatedAs($owner);

        // 2. POST /logout cleanly terminates the session
        $postRes = $this->post('/logout');
        $postRes->assertRedirect(route('login'));
        $this->assertGuest();

        // 3. Protected routes redirect to /login after logout
        $this->get('/app/foundation')->assertRedirect(route('login'));
    }

    public function test_scenario_h_historical_attribution_preserved_after_member_suspension_or_revocation(): void
    {
        $fx = $this->createProClinicFixture();
        $tenant = $fx['tenant'];
        $branch = $fx['mainBranch'];
        $owner = $fx['owner'];

        $doctor = new User([
            'first_name' => 'Marco',
            'last_name' => 'Diaz',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'sso-only',
        ]);
        $doctor->setEmailAddress('dr.marco@metrodental.ph');
        $doctor->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'license_number' => 'PRC-007711',
            'specialization' => 'General Dentistry',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $profile->verify($owner);

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-HIST-0001',
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'dob' => '1992-03-10',
            'gender' => 'female',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $appointment = Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->format('Y-m-d'),
            'scheduled_start_at' => now()->subHour(),
            'scheduled_end_at' => now(),
            'status' => 'completed',
        ]);

        // Owner revokes the doctor's clinic membership
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);

        $this->postJson("/app/foundation/members/{$doctor->id}/revoke")
            ->assertOk()
            ->assertJsonPath('status', 'inactive');

        // Historical appointment still exists and preserves dentist_user_id attribution
        $this->assertDatabaseHas('appointments', [
            'id' => $appointment->id,
            'dentist_user_id' => $doctor->id,
            'status' => 'completed',
        ]);

        // Audit trail recorded the revocation
        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $tenant->id)
                ->where('action', 'workforce.member.revoked')
                ->exists()
        );
    }

    /**
     * Scenario I: Direct Workforce Account Activation & Password Authentication
     * Verifies that an invited doctor can activate their account by setting their name and password,
     * immediately enters the clinic, and can sign in with email and password subsequently.
     */
    public function test_scenario_i_invited_doctor_can_setup_account_with_password_and_login_directly(): void
    {
        $fx = $this->createProClinicFixture();
        $tenant = $fx['tenant'];
        $owner = $fx['owner'];
        $branch = $fx['mainBranch'];

        // 1. Admin issues doctor invitation
        $rawToken = bin2hex(random_bytes(32));
        $docEmail = 'dr.juan.delacruz@smilecraft.test';
        $invitation = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'invited_by_user_id' => $owner->id,
            'email' => $docEmail,
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac($docEmail),
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'branch_ids' => [$branch->id],
            'primary_branch_id' => $branch->id,
            'license_number' => 'PRC-0098765',
            'specialization' => 'Orthodontics',
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
        ]);

        // 2. Visiting invitation link redirects to login with session invitation context
        $visitRes = $this->get("/invitations/workforce/{$rawToken}");
        $visitRes->assertRedirect('/login?notice=workforce_invitation_ready');
        $visitRes->assertSessionHas('invitation_token', $rawToken);
        $visitRes->assertSessionHas('login_hint', $docEmail);
        $visitRes->assertSessionHas('invitation_clinic', $tenant->name);
        $visitRes->assertSessionHas('invitation_role', 'doctor');

        // 3. Complete setup with name and password
        $setupRes = $this->post('/invitations/workforce/setup', [
            'token' => $rawToken,
            'first_name' => 'Dr. Juan',
            'last_name' => 'Dela Cruz',
            'password' => 'ClinicDoctor2026!',
            'password_confirmation' => 'ClinicDoctor2026!',
        ]);

        $setupRes->assertRedirect(route('home'));
        $this->assertTrue(Auth::check());
        $authDoctor = Auth::user();
        $this->assertSame('Dr. Juan', $authDoctor->first_name);
        $this->assertSame('Dela Cruz', $authDoctor->last_name);
        $this->assertSame('doctor', $authDoctor->role);

        // Membership and DentistProfile created
        $membership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $authDoctor->id)->first();
        $this->assertNotNull($membership);
        $this->assertSame('active', $membership->status);
        $this->assertSame('doctor', $membership->role);

        $dentistProfile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $authDoctor->id)->first();
        $this->assertNotNull($dentistProfile);
        $this->assertSame(DentistProfile::STATUS_UNVERIFIED, $dentistProfile->verification_status);
        $this->assertSame('PRC-0098765', $dentistProfile->license_number);

        // Invitation marked accepted and single-use enforced
        $invitation->refresh();
        $this->assertSame('accepted', $invitation->status);
        $this->assertSame((int) $authDoctor->id, (int) $invitation->accepted_by_user_id);

        $this->post('/invitations/workforce/setup', [
            'token' => $rawToken,
            'first_name' => 'Dr. Juan',
            'last_name' => 'Dela Cruz',
            'password' => 'ClinicDoctor2026!',
            'password_confirmation' => 'ClinicDoctor2026!',
        ])->assertRedirect('/login?error=INVITATION_ACCEPTED');

        // 4. Doctor logs out
        $this->post('/logout');
        $this->assertFalse(Auth::check());

        // 5. Doctor logs in with email and password
        $loginRes = $this->post('/login', [
            'email' => $docEmail,
            'password' => 'ClinicDoctor2026!',
        ]);
        $loginRes->assertRedirect(route('app.dcc.index'));
        $this->assertTrue(Auth::check());
        $this->assertSame((int) $authDoctor->id, (int) Auth::id());

        // 6. Incorrect password fails authentication
        $this->post('/logout');
        $this->assertFalse(Auth::check());

        $badLoginRes = $this->post('/login', [
            'email' => $docEmail,
            'password' => 'WrongPassword999!',
        ]);
        $badLoginRes->assertSessionHasErrors('email');
        $this->assertFalse(Auth::check());
    }

    public function test_scenario_iv_admin_can_edit_staff_member_details_including_email_and_branches(): void
    {
        ['tenant' => $tenant, 'mainBranch' => $branch1, 'owner' => $admin] = $this->createProClinicFixture();

        $branch2 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Alabang Branch',
            'slug' => 'alabang-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $staffUser = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'role' => 'staff',
            'status' => 'active',
            'password' => \Illuminate\Support\Facades\Hash::make('OldPassword123!'),
        ]);
        $staffUser->setEmailAddress('maria.santos@clinic.test');
        $staffUser->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staffUser->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'status' => 'active',
            'primary_branch_id' => $branch1->id,
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $staffUser->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->actingAs($admin);
        session(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch1->id]);

        $updateRes = $this->patchJson("/app/foundation/members/{$staffUser->id}", [
            'first_name' => 'Maria Clara',
            'last_name' => 'Santos-Reyes',
            'email' => 'maria.reyes@clinic.test',
            'phone' => '+639171234567',
            'workforce_code' => 'WF-REC-001',
            'staff_category' => 'administrative_staff',
            'primary_branch_id' => $branch2->id,
            'branch_ids' => [$branch1->id, $branch2->id],
            'operational_preset' => 'team_based',
        ]);

        $updateRes->assertStatus(200);
        $updateRes->assertJson(['success' => true]);

        $staffUser->refresh();
        $this->assertSame('Maria Clara', $staffUser->first_name);
        $this->assertSame('Santos-Reyes', $staffUser->last_name);
        $this->assertSame('maria.reyes@clinic.test', $staffUser->email);
        $this->assertSame('+639171234567', $staffUser->phone);

        $this->assertDatabaseHas('branch_memberships', [
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'user_id' => $staffUser->id,
            'status' => 'active',
        ]);
    }

    public function test_scenario_v_admin_can_initiate_password_reset_for_local_credential_staff_member(): void
    {
        ['tenant' => $tenant, 'mainBranch' => $branch, 'owner' => $admin] = $this->createProClinicFixture();

        $staffUser = User::create([
            'first_name' => 'Carlo',
            'last_name' => 'Mendoza',
            'role' => 'staff',
            'status' => 'active',
            'password' => \Illuminate\Support\Facades\Hash::make('InitialPassword123!'),
        ]);
        $staffUser->setEmailAddress('carlo.mendoza@clinic.test');
        $staffUser->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staffUser->id,
            'role' => 'staff',
            'status' => 'active',
            'primary_branch_id' => $branch->id,
        ]);

        $this->actingAs($admin);
        session(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id]);

        $resetRes = $this->postJson("/app/foundation/members/{$staffUser->id}/reset-password");
        $resetRes->assertStatus(200);
        $resetRes->assertJson(['success' => true, 'is_oidc_only' => false]);
    }

    public function test_scenario_vi_admin_password_reset_for_oidc_only_staff_is_rejected_with_explanatory_guidance(): void
    {
        ['tenant' => $tenant, 'mainBranch' => $branch, 'owner' => $admin] = $this->createProClinicFixture();

        // OIDC-only user: has external identity and null local password
        $oidcUser = User::create([
            'first_name' => 'Sophia',
            'last_name' => 'Tan',
            'role' => 'staff',
            'status' => 'active',
            'password' => null,
        ]);
        $oidcUser->setEmailAddress('sophia.tan@xoftwarex.com');
        $oidcUser->save();

        \Illuminate\Support\Facades\DB::table('external_identities')->insert([
            'user_id' => $oidcUser->id,
            'issuer' => 'https://staging.xoftwarex.com',
            'subject' => 'usr_xwx_sophia_'.uniqid(),
            'linked_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $oidcUser->id,
            'role' => 'staff',
            'status' => 'active',
            'primary_branch_id' => $branch->id,
        ]);

        $this->actingAs($admin);
        session(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id]);

        $resetRes = $this->postJson("/app/foundation/members/{$oidcUser->id}/reset-password");
        $resetRes->assertStatus(422);
        $resetRes->assertJson([
            'success' => false,
            'is_oidc_only' => true,
        ]);
        $this->assertStringContainsString('Xoftware X', $resetRes->json('message'));

        $oidcUser->refresh();
        $this->assertNull($oidcUser->password);
    }

    public function test_workforce_self_action_owner_protection_and_branch_admin_guards_enforce_boundaries(): void
    {
        Queue::fake();
        ['tenant' => $tenant, 'mainBranch' => $branchA, 'owner' => $owner] = $this->createProClinicFixture();

        $branchB = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'BGC Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // Second Clinic Owner (suspended) and regular Clinic Admin
        $secondOwner = new User([
            'first_name' => 'Second',
            'last_name' => 'Owner',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('secret123'),
        ]);
        $secondOwner->setEmailAddress('second.owner.'.uniqid().'@metrodental.ph');
        $secondOwner->save();
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $secondOwner->id,
            'role' => 'org_owner',
            'status' => 'suspended',
            'primary_branch_id' => $branchA->id,
        ]);

        $clinicAdmin = new User([
            'first_name' => 'Carlos',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('secret123'),
        ]);
        $clinicAdmin->setEmailAddress('carlos.admin.'.uniqid().'@metrodental.ph');
        $clinicAdmin->save();
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $clinicAdmin->id,
            'role' => 'admin',
            'status' => 'active',
            'primary_branch_id' => $branchA->id,
        ]);

        // Branch Manager assigned strictly to Branch A
        $branchAdmin = new User([
            'first_name' => 'Bianca',
            'last_name' => 'BranchAdmin',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('secret123'),
        ]);
        $branchAdmin->setEmailAddress('bianca.ba.'.uniqid().'@metrodental.ph');
        $branchAdmin->save();
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $branchAdmin->id,
            'role' => 'branch_admin',
            'status' => 'active',
            'primary_branch_id' => $branchA->id,
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'user_id' => $branchAdmin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $staff = new User([
            'first_name' => 'Maria',
            'last_name' => 'Staff',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('secret123'),
        ]);
        $staff->setEmailAddress('maria.staff.'.uniqid().'@metrodental.ph');
        $staff->save();
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'status' => 'active',
            'primary_branch_id' => $branchA->id,
        ]);

        // Pending invitations: admin in Branch A, staff in Branch A, staff in Branch B
        $adminInvite = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'email' => 'pending.admin.'.uniqid().'@metrodental.ph',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('pending.admin.'.uniqid().'@metrodental.ph'),
            'first_name' => 'Admin',
            'last_name' => 'Invitee',
            'role' => 'admin',
            'staff_category' => 'clinic_manager',
            'branch_ids' => [$branchA->id],
            'primary_branch_id' => $branchA->id,
            'token_hash' => hash('sha256', 'tok-admin-'.uniqid()),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
            'invited_by_user_id' => $owner->id,
        ]);
        $branchAStaffInvite = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'email' => 'pending.a.'.uniqid().'@metrodental.ph',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('pending.a.'.uniqid().'@metrodental.ph'),
            'first_name' => 'Ana',
            'last_name' => 'BranchA',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$branchA->id],
            'primary_branch_id' => $branchA->id,
            'token_hash' => hash('sha256', 'tok-a-'.uniqid()),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
            'invited_by_user_id' => $owner->id,
        ]);
        $branchBStaffInvite = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'email' => 'pending.b.'.uniqid().'@metrodental.ph',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('pending.b.'.uniqid().'@metrodental.ph'),
            'first_name' => 'Ben',
            'last_name' => 'BranchB',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$branchB->id],
            'primary_branch_id' => $branchB->id,
            'token_hash' => hash('sha256', 'tok-b-'.uniqid()),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
            'invited_by_user_id' => $owner->id,
        ]);

        // 1. Self-edit profile succeeds while self-escalation and self-suspension fail 403
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branchA->id,
        ]);
        $this->patchJson("/app/foundation/members/{$owner->id}", [
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez-Updated',
            'phone' => '+639171112222',
        ])->assertOk();
        $this->patchJson("/app/foundation/members/{$owner->id}", [
            'first_name' => 'Victoria',
            'operational_preset' => 'all_in_one',
        ])->assertStatus(403);
        $this->postJson("/app/foundation/members/{$owner->id}/suspend")->assertStatus(403);
        $this->postJson("/app/foundation/members/{$owner->id}/restore")->assertStatus(403);

        // 2. Clinic Admin cannot restore a suspended Clinic Owner or assign Clinic Owner branches
        $this->actingAs($clinicAdmin)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branchA->id,
        ]);
        $this->postJson("/app/foundation/members/{$secondOwner->id}/restore")->assertStatus(403);
        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $owner->id,
            'branch_id' => $branchB->id,
            'assigned' => true,
        ])->assertStatus(403);

        // Clinic Owner can restore suspended second Clinic Owner & assign owner branch
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branchA->id,
        ]);
        $this->postJson("/app/foundation/members/{$secondOwner->id}/restore")->assertOk();
        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $owner->id,
            'branch_id' => $branchB->id,
            'assigned' => true,
        ])->assertOk();

        // 3. Branch Admin restrictions: denied suspend/restore, denied admin/cross-branch invitations, allowed own-branch staff
        $this->actingAs($branchAdmin)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branchA->id,
        ]);
        $this->postJson("/app/foundation/members/{$staff->id}/suspend")->assertStatus(403);
        $this->postJson("/app/foundation/members/{$staff->id}/restore")->assertStatus(403);
        $this->postJson("/app/foundation/invitations/{$adminInvite->id}/resend")->assertStatus(403);
        $this->postJson("/app/foundation/invitations/{$adminInvite->id}/revoke")->assertStatus(403);
        $this->postJson("/app/foundation/invitations/{$branchBStaffInvite->id}/resend")->assertStatus(403);
        $this->postJson("/app/foundation/invitations/{$branchBStaffInvite->id}/revoke")->assertStatus(403);

        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $staff->id,
            'branch_id' => $branchB->id,
            'assigned' => true,
        ])->assertStatus(403);
        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $staff->id,
            'branch_id' => $branchA->id,
            'assigned' => true,
        ])->assertOk();
        $this->postJson("/app/foundation/invitations/{$branchAStaffInvite->id}/resend")->assertOk();
        $this->postJson("/app/foundation/invitations/{$branchAStaffInvite->id}/revoke")->assertOk();
    }
}
