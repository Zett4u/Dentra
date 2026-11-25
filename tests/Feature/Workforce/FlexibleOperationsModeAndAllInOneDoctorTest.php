<?php

namespace Tests\Feature\Workforce;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FlexibleOperationsModeAndAllInOneDoctorTest extends TestCase
{
    use RefreshDatabase;

    private function createSoloClinicFixture(): array
    {
        $tenant = Tenant::create([
            'name' => 'Dr. Cruz Solo Dental Studio',
            'slug' => 'cruz-solo-dental-'.uniqid(),
            'xoftware_org_id' => 'org-uuid-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'default_clinical_chart' => 'split',
            'operations_mode' => 'solo_practice',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => [
                'appointments',
                'patients',
                'emr',
                'clinic_billing',
                'queue',
                'max_users' => 5,
                'max_doctors' => 2,
                'max_branches' => 2,
            ],
            'subscription_version' => 1,
        ]);

        $makatiBranch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Makati Studio Branch',
            'slug' => 'makati-studio',
            'status' => 'active',
            'operations_mode' => 'solo_practice',
        ]);

        $bgcBranch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'BGC Satellite Branch',
            'slug' => 'bgc-satellite',
            'status' => 'active',
            'operations_mode' => 'team_based',
        ]);

        // Owner/Admin
        $owner = new User([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'password123',
        ]);
        $owner->setEmailAddress('owner.'.uniqid().'@cruzstudio.local');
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
            'branch_id' => $makatiBranch->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // All-in-One Doctor
        $doctor = new User([
            'first_name' => 'Juan',
            'last_name' => 'Cruz',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'password123',
        ]);
        $doctor->setEmailAddress('dr.juan.'.uniqid().'@cruzstudio.local');
        $doctor->save();

        $doctorMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'operational_preset' => 'all_in_one',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $doctorProfile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'license_number' => 'PRC-DENT-884920',
            'specialization' => 'General Clinical Dentistry',
            'can_prescribe' => true,
            'can_supervise' => true,
            'can_collect_payments' => true,
            'verification_status' => DentistProfile::STATUS_UNVERIFIED,
        ]);
        $doctorProfile->verify($owner);

        // Assigned to Makati with All-in-One and BGC with Doctor Only
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $makatiBranch->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'operational_preset' => 'all_in_one',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $bgcBranch->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'operational_preset' => 'doctor_only',
            'status' => 'active',
        ]);

        return compact('tenant', 'makatiBranch', 'bgcBranch', 'owner', 'doctor', 'doctorProfile', 'doctorMembership');
    }

    public function test_owner_can_configure_clinic_operations_mode_and_audit_event_is_recorded(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $makati = $fixture['makatiBranch'];
        $owner = $fixture['owner'];

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        $response = $this->postJson('/app/foundation/preferences', [
            'default_clinical_chart' => 'odontogram',
            'operations_mode' => 'solo_practice',
        ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('operations_mode', 'solo_practice');

        $this->assertDatabaseHas('tenants', [
            'id' => $tenant->id,
            'operations_mode' => 'solo_practice',
        ]);

        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $tenant->id)
                ->where('action', 'clinic.operations_mode.updated')
                ->exists()
        );
    }

    public function test_all_in_one_doctor_full_lifecycle_walkthrough_without_account_switching(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $branch = $fixture['makatiBranch'];
        $doctor = $fixture['doctor'];

        // Doctor logs in directly with ONE single account in Makati Branch
        $this->actingAs($doctor)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);

        TenantContext::set(new TenantContext(
            tenantId: $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: 'active',
            userId: $doctor->id,
            role: 'doctor'
        ));
        BranchContext::set(new BranchContext(
            branchId: $branch->id,
            tenantId: $tenant->id,
            branchName: $branch->name,
            status: 'active',
            userId: $doctor->id,
            role: 'doctor'
        ));

        $resolver = app(CapabilityResolver::class);

        // Verify All-in-One Doctor capabilities are active through single account
        $this->assertTrue($resolver->can($doctor, 'patients.create'));
        $this->assertTrue($resolver->can($doctor, 'queue.manage'));
        $this->assertTrue($resolver->can($doctor, 'appointments.create'));
        $this->assertTrue($resolver->can($doctor, 'appointments.reschedule'));
        $this->assertTrue($resolver->can($doctor, 'visits.open'));
        $this->assertTrue($resolver->can($doctor, 'visits.complete'));
        $this->assertTrue($resolver->can($doctor, 'clinical_records.write'));
        $this->assertTrue($resolver->can($doctor, 'billing.write'));
        $this->assertTrue($resolver->can($doctor, 'billing.process_payment'));

        // High-risk owner actions remain strictly blocked
        $this->assertFalse($resolver->can($doctor, 'billing.void_invoice'));
        $this->assertFalse($resolver->can($doctor, 'branches.manage'));
        $this->assertFalse($resolver->can($doctor, 'users.manage'));

        // 1. Doctor registers a walk-in patient
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-SOLO-001',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'dob' => '1995-04-12',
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

        // 2. Doctor books appointment
        $today = now()->format('Y-m-d');
        $appointment = Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => now(),
            'scheduled_end_at' => now()->addHour(),
            'status' => 'confirmed',
            'booked_by_user_id' => $doctor->id,
        ]);

        // 3. Doctor checks in patient & creates queue ticket
        $checkInRes = $this->postJson('/app/queue/tickets', [
            'patient_id' => $patient->id,
            'dentist_user_id' => $doctor->id,
            'appointment_id' => $appointment->id,
            'queue_type' => 'fixed_one_hour',
        ]);
        $checkInRes->assertStatus(201)->assertJsonPath('success', true);
        $ticketId = $checkInRes->json('ticket_id');

        // 4. Doctor calls patient
        $callRes = $this->postJson('/app/queue/call-next', [
            'dentist_user_id' => $doctor->id,
        ]);
        $callRes->assertOk()->assertJsonPath('success', true);

        // 5. Doctor starts clinical visit and writes clinical notes
        $visit = PatientVisit::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'appointment_id' => $appointment->id,
            'visit_type' => 'consultation',
            'chief_complaint' => 'Toothache on upper right molar',
            'clinical_summary' => 'Localized pulpitis tooth 16',
            'status' => 'open',
            'started_at' => now(),
        ]);

        $encounterRes = $this->postJson("/app/clinical/encounters/{$visit->id}/complete", [
            'follow_up_decision' => 'none',
            'clinical_summary' => 'Direct pulp capping performed. Patient tolerated well.',
        ]);
        $encounterRes->assertOk();

        // 6. Doctor creates clinical follow-up
        $followUpRes = $this->postJson('/app/follow-ups', [
            'patient_id' => $patient->id,
            'dentist_id' => $doctor->id,
            'followup_type' => 'post_treatment',
            'priority' => 'normal',
            'due_date' => Carbon::today()->addDays(7)->toDateString(),
            'recommended_action' => 'Check pulp vitality and restoration margins',
        ]);
        $followUpRes->assertStatus(201);

        // 7. Doctor records partial payment and issues receipt
        $invoice = Invoice::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'created_by_user_id' => $doctor->id,
            'invoice_number' => 'INV-SOLO-'.uniqid(),
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 3500.00,
            'total_amount' => 3500.00,
            'amount_paid' => 0.00,
            'balance_due' => 3500.00,
        ]);

        $payRes = $this->postJson("/app/billing/invoices/{$invoice->id}/payments", [
            'payment_method' => 'cash',
            'amount' => 2000.00,
            'notes' => 'Partial cash downpayment accepted by Dr. Cruz',
        ]);
        $payRes->assertOk()->assertJsonPath('success', true);

        // Verify invoice balance updated correctly
        $this->assertEquals(1500.00, (float) $invoice->fresh()->balance_due);

        // 8. Verify the doctor is recorded as the real actor across ALL database records
        $this->assertDatabaseHas('appointments', [
            'id' => $appointment->id,
            'booked_by_user_id' => $doctor->id,
            'dentist_user_id' => $doctor->id,
        ]);
        $this->assertDatabaseHas('patient_visits', [
            'id' => $visit->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
        ]);
        $this->assertDatabaseHas('payment_transactions', [
            'invoice_id' => $invoice->id,
            'recorded_by_user_id' => $doctor->id,
            'amount' => 2000.00,
        ]);
    }

    public function test_branch_scoped_capabilities_doctor_all_in_one_in_branch_a_is_doctor_only_in_branch_b(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $makati = $fixture['makatiBranch'];
        $bgc = $fixture['bgcBranch'];
        $doctor = $fixture['doctor'];

        $resolver = app(CapabilityResolver::class);

        // In Makati (Solo Practice branch): Doctor holds All-in-One capabilities
        $makatiTenantCtx = new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $doctor->id, 'doctor');
        $makatiBranchCtx = new BranchContext($makati->id, $tenant->id, $makati->name, 'active', $doctor->id, 'doctor');

        $this->assertTrue($resolver->can($doctor, 'queue.manage', $makatiTenantCtx, $makatiBranchCtx));
        $this->assertTrue($resolver->can($doctor, 'billing.write', $makatiTenantCtx, $makatiBranchCtx));
        $this->assertTrue($resolver->can($doctor, 'visits.open', $makatiTenantCtx, $makatiBranchCtx));

        // In BGC (Team-Based branch with doctor_only preset): Doctor holds strictly clinical capabilities
        $bgcTenantCtx = new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $doctor->id, 'doctor');
        $bgcBranchCtx = new BranchContext($bgc->id, $tenant->id, $bgc->name, 'active', $doctor->id, 'doctor');

        $this->assertFalse($resolver->can($doctor, 'queue.manage', $bgcTenantCtx, $bgcBranchCtx));
        $this->assertTrue($resolver->can($doctor, 'visits.open', $bgcTenantCtx, $bgcBranchCtx));
        $this->assertTrue($resolver->can($doctor, 'clinical_records.write', $bgcTenantCtx, $bgcBranchCtx));
    }

    public function test_doctor_only_account_is_strictly_denied_reception_and_billing_writes(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $bgc = $fixture['bgcBranch'];
        $doctor = $fixture['doctor'];

        // In BGC branch, doctor is set to doctor_only
        $this->actingAs($doctor)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $bgc->id,
        ]);

        TenantContext::set(new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $doctor->id, 'doctor'));
        BranchContext::set(new BranchContext($bgc->id, $tenant->id, $bgc->name, 'active', $doctor->id, 'doctor'));

        // Navigating to reception dashboard fails with 403
        $this->get('/app/staff/dashboard')->assertStatus(403);
    }

    public function test_receptionist_cannot_gain_clinical_signing_privileges_even_with_overrides(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $makati = $fixture['makatiBranch'];

        $staff = new User([
            'first_name' => 'Clara',
            'last_name' => 'Staff',
            'role' => 'staff',
            'status' => 'active',
            'password' => 'password123',
        ]);
        $staff->setEmailAddress('staff.'.uniqid().'@cruzstudio.local');
        $staff->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'capability_overrides' => [
                'visits.open' => true,
                'visits.complete' => true,
                'clinical_records.write' => true,
                'odontogram.write' => true,
            ],
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $makati->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->actingAs($staff)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        $tenantCtx = new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $staff->id, 'staff');
        $branchCtx = new BranchContext($makati->id, $tenant->id, $makati->name, 'active', $staff->id, 'staff');
        TenantContext::set($tenantCtx);
        BranchContext::set($branchCtx);

        $resolver = app(CapabilityResolver::class);

        // Security Invariant: Staff CANNOT gain clinical capabilities
        $this->assertFalse($resolver->can($staff, 'visits.open', $tenantCtx, $branchCtx));
        $this->assertFalse($resolver->can($staff, 'visits.complete', $tenantCtx, $branchCtx));
        $this->assertFalse($resolver->can($staff, 'clinical_records.write', $tenantCtx, $branchCtx));
        $this->assertFalse($resolver->can($staff, 'odontogram.write', $tenantCtx, $branchCtx));

        // Navigating to Doctor Command Center fails closed with 403
        $this->get('/app/dcc')->assertStatus(403);
    }

    public function test_removing_reception_capability_immediately_denies_queue_mutations(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $makati = $fixture['makatiBranch'];
        $owner = $fixture['owner'];
        $doctor = $fixture['doctor'];

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        // Owner revokes queue.manage capability for doctor in Makati branch
        $res = $this->patchJson("/app/foundation/members/{$doctor->id}", [
            'capability_overrides' => [
                'queue.manage' => false,
            ],
        ]);
        $res->assertOk();

        // Switch to doctor session in Makati
        $this->actingAs($doctor)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        $tenantCtx = new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $doctor->id, 'doctor');
        $branchCtx = new BranchContext($makati->id, $tenant->id, $makati->name, 'active', $doctor->id, 'doctor');
        TenantContext::set($tenantCtx);
        BranchContext::set($branchCtx);

        $resolver = app(CapabilityResolver::class);
        $this->assertFalse($resolver->can($doctor, 'queue.manage', $tenantCtx, $branchCtx));
    }

    public function test_updating_team_member_accepts_team_based_operational_preset(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $makati = $fixture['makatiBranch'];
        $owner = $fixture['owner'];

        $staff = User::create([
            'first_name' => 'Clara',
            'last_name' => 'TeamDesk',
            'role' => 'staff',
            'status' => 'active',
            'password' => 'Pass123!',
        ]);
        $staff->setEmailAddress('clara.team@dental.test');
        $staff->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $makati->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        $res = $this->patchJson("/app/foundation/members/{$staff->id}", [
            'staff_category' => 'administrative_staff',
            'operational_preset' => 'team_based',
        ]);

        $res->assertOk()->assertJsonPath('success', true);
        $this->assertDatabaseHas('tenant_memberships', [
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'staff_category' => 'administrative_staff',
            'operational_preset' => 'team_based',
        ]);
    }

    public function test_solo_practice_mode_allows_admin_without_verified_standing_and_denies_staff_from_calling_next(): void
    {
        $fixture = $this->createSoloClinicFixture();
        $tenant = $fixture['tenant'];
        $makati = $fixture['makatiBranch'];
        $owner = $fixture['owner'];

        // Create an unverified receptionist/staff user
        $receptionist = User::create([
            'first_name' => 'Sara',
            'last_name' => 'Reception',
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $receptionist->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $makati->id,
            'user_id' => $receptionist->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-SOLO-CALL-01',
            'first_name' => 'Pedro',
            'last_name' => 'Penduko',
            'date_of_birth' => '1995-05-15',
            'gender' => 'male',
        ]);

        QueueTicket::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $makati->id,
            'patient_id' => $patient->id,
            'queue_code' => 'W-001',
            'queue_number' => 1,
            'queue_date' => now($makati->getTimezone())->toDateString(),
            'queue_type' => 'open_time',
            'status' => 'waiting',
            'is_walk_in' => true,
            'check_in_time' => now(),
            'checked_in_by_user_id' => $receptionist->id,
        ]);

        $this->actingAs($receptionist)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        // Unverified staff/receptionist must remain denied from calling patients into clinical chair sessions even in solo practice
        $staffCallRes = $this->postJson('/app/queue/call-next');
        $staffCallRes->assertStatus(403);
        $this->assertDatabaseHas('queue_tickets', [
            'tenant_id' => $tenant->id,
            'branch_id' => $makati->id,
            'patient_id' => $patient->id,
            'status' => 'waiting',
        ]);

        // Solo-practice clinic owner/admin (even without verified DentistProfile) can call next patient
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $makati->id,
        ]);

        $callRes = $this->postJson('/app/queue/call-next');
        $callRes->assertOk()->assertJsonPath('success', true);
        $this->assertDatabaseHas('queue_tickets', [
            'tenant_id' => $tenant->id,
            'branch_id' => $makati->id,
            'patient_id' => $patient->id,
            'status' => 'current',
        ]);
    }
}

