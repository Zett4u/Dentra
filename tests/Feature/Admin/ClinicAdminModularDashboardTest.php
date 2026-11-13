<?php

namespace Tests\Feature\Admin;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PaymentTransaction;
use App\Models\ProcedureTemplate;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ClinicAdminModularDashboardTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $first, string $last, string $role, string $emailPrefix): User
    {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'central-sso-only',
        ]);
        $u->setEmailAddress($emailPrefix.'.'.uniqid().'@dentra-test.ph');
        $u->save();

        return $u;
    }

    private function createMultiBranchProFixture(): array
    {
        $tenant = Tenant::create([
            'name' => 'Apex Dental Group',
            'slug' => 'apex-dental-'.uniqid(),
            'xoftware_org_id' => 'org-'.uniqid(),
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

        $branch1 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Makati Flagship',
            'slug' => 'makati-flagship',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => 'Mon–Sat • 9:00 AM – 6:00 PM',
        ]);

        $branch2 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'BGC Satellite',
            'slug' => 'bgc-satellite',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => 'Mon–Fri • 10:00 AM – 7:00 PM',
        ]);

        $owner = $this->makeUser('Victoria', 'Dominguez', 'admin', 'owner');
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'staff_category' => 'clinic_owner',
            'primary_branch_id' => $branch1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $branchAdmin = $this->makeUser('Marco', 'Villanueva', 'admin', 'branchadmin');
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $branchAdmin->id,
            'role' => 'branch_admin',
            'staff_category' => 'branch_manager',
            'primary_branch_id' => $branch1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $branchAdmin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $staff = $this->makeUser('Anna', 'Reyes', 'staff', 'staff');
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'primary_branch_id' => $branch1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $verifiedDoc = $this->makeUser('Elena', 'Lim', 'doctor', 'doclim');
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $verifiedDoc->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'primary_branch_id' => $branch1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $verifiedDoc->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $verifiedProfile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $verifiedDoc->id,
            'license_number' => 'PRC-001122',
            'specialization' => 'Orthodontics',
            'primary_branch_id' => $branch1->id,
            'expires_at' => now()->addDays(15),
            'queue_status' => 'available',
            'can_prescribe' => true,
        ]);
        $verifiedProfile->verify($owner, now()->addDays(15));

        $unverifiedDoc = $this->makeUser('Gabriel', 'Cruz', 'doctor', 'doccruz');
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $unverifiedDoc->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'primary_branch_id' => $branch2->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'user_id' => $unverifiedDoc->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $unverifiedDoc->id,
            'license_number' => 'PRC-998877',
            'specialization' => 'Prosthodontics',
            'primary_branch_id' => $branch2->id,
            'queue_status' => 'available',
        ]);

        return compact('tenant', 'branch1', 'branch2', 'owner', 'branchAdmin', 'staff', 'verifiedDoc', 'unverifiedDoc');
    }

    public function test_admin_dashboard_computes_real_branch_and_tenant_metrics_excluding_void_invoices(): void
    {
        $fx = $this->createMultiBranchProFixture();
        $tenant = $fx['tenant'];
        $branch1 = $fx['branch1'];
        $branch2 = $fx['branch2'];
        $owner = $fx['owner'];
        $staff = $fx['staff'];
        $verifiedDoc = $fx['verifiedDoc'];
        $unverifiedDoc = $fx['unverifiedDoc'];

        $nowLocal = CarbonImmutable::now('Asia/Manila');
        $today = $nowLocal->toDateString();

        $patient1 = Patient::create([
            'tenant_id' => $tenant->id,
            'first_name' => 'SecretPatient',
            'last_name' => 'ConfidentialOne',
            'dob' => '1990-01-01',
            'gender' => 'female',
            'chart_number' => 'CHT-1001',
            'status' => 'active',
        ]);

        $patient2 = Patient::create([
            'tenant_id' => $tenant->id,
            'first_name' => 'SecretPatient',
            'last_name' => 'ConfidentialTwo',
            'dob' => '1985-05-05',
            'gender' => 'male',
            'chart_number' => 'CHT-1002',
            'status' => 'active',
        ]);

        // Appointments across branches
        Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'patient_id' => $patient1->id,
            'dentist_user_id' => $verifiedDoc->id,
            'appointment_day' => $today,
            'scheduled_start_at' => $nowLocal->setTime(9, 0)->utc(),
            'scheduled_end_at' => $nowLocal->setTime(10, 0)->utc(),
            'status' => 'confirmed',
        ]);
        Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'patient_id' => $patient1->id,
            'dentist_user_id' => $verifiedDoc->id,
            'appointment_day' => $nowLocal->addDays(2)->toDateString(),
            'scheduled_start_at' => $nowLocal->addDays(2)->setTime(11, 0)->utc(),
            'scheduled_end_at' => $nowLocal->addDays(2)->setTime(12, 0)->utc(),
            'status' => 'pending_confirmation',
        ]);
        Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'patient_id' => $patient2->id,
            'dentist_user_id' => $unverifiedDoc->id,
            'appointment_day' => $today,
            'scheduled_start_at' => $nowLocal->setTime(14, 0)->utc(),
            'scheduled_end_at' => $nowLocal->setTime(15, 0)->utc(),
            'status' => 'completed',
        ]);

        // Live queue across branches
        QueueTicket::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'patient_id' => $patient1->id,
            'dentist_user_id' => $verifiedDoc->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'W-01',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'status' => 'waiting',
            'checked_in_by_user_id' => $staff->id,
            'check_in_time' => now(),
        ]);
        QueueTicket::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'patient_id' => $patient1->id,
            'dentist_user_id' => $verifiedDoc->id,
            'queue_date' => $today,
            'queue_number' => 2,
            'queue_code' => 'A-01',
            'queue_type' => 'fixed_one_hour',
            'is_walk_in' => false,
            'status' => 'current',
            'checked_in_by_user_id' => $staff->id,
            'check_in_time' => now(),
        ]);
        QueueTicket::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'patient_id' => $patient2->id,
            'dentist_user_id' => $unverifiedDoc->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'B-01',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'status' => 'done',
            'checked_in_by_user_id' => $staff->id,
            'check_in_time' => now(),
        ]);

        // Billing: Branch 1 finalized partial invoice, Branch 2 finalized paid invoice, Branch 1 VOID invoice (must be excluded)
        $inv1 = Invoice::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'invoice_number' => 'INV-0001',
            'patient_id' => $patient1->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'partial',
            'total_amount' => 4000.00,
            'amount_paid' => 1500.00,
            'balance_due' => 2500.00,
            'created_by_user_id' => $owner->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'invoice_id' => $inv1->id,
            'payment_number' => 'PAY-0001',
            'action' => 'payment',
            'amount' => 1500.00,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $staff->id,
            'recorded_at' => now(),
        ]);

        $inv2 = Invoice::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'invoice_number' => 'INV-0002',
            'patient_id' => $patient2->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'total_amount' => 3000.00,
            'amount_paid' => 3000.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $owner->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'invoice_id' => $inv2->id,
            'payment_number' => 'PAY-0002',
            'action' => 'payment',
            'amount' => 3000.00,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $staff->id,
            'recorded_at' => now(),
        ]);

        $voidInv = Invoice::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'invoice_number' => 'INV-VOID-1',
            'patient_id' => $patient1->id,
            'invoice_status' => 'void',
            'payment_status' => 'unpaid',
            'total_amount' => 9999.00,
            'amount_paid' => 9999.00,
            'balance_due' => 9999.00,
            'created_by_user_id' => $owner->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'invoice_id' => $voidInv->id,
            'payment_number' => 'PAY-VOID-1',
            'action' => 'payment',
            'amount' => 9999.00,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $staff->id,
            'recorded_at' => now(),
        ]);

        // Follow-ups
        ClinicalFollowUp::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'patient_id' => $patient1->id,
            'follow_up_type' => 'recall',
            'recommended_due_date' => $nowLocal->subDays(2)->toDateString(),
            'status' => ClinicalFollowUp::STATUS_SCHEDULED,
        ]);
        ClinicalFollowUp::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'patient_id' => $patient2->id,
            'follow_up_type' => 'post_op',
            'recommended_due_date' => $today,
            'status' => ClinicalFollowUp::STATUS_AWAITING_RESPONSE,
        ]);

        // Failed email delivery & expiring invite & audit event
        NotificationDelivery::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'channel' => 'email',
            'recipient_reference' => 'redacted@example.com',
            'event_type' => 'follow_up.recall',
            'status' => 'failed_terminal',
            'idempotency_key' => hash('sha256', Str::uuid()->toString()),
        ]);

        $inviteEmail = WorkforceInvitation::normalizeEmail('pending.hire@dentra-test.ph');
        WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'invited_by_user_id' => $owner->id,
            'email' => $inviteEmail,
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac($inviteEmail),
            'first_name' => 'Pending',
            'last_name' => 'Hire',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$branch1->id],
            'primary_branch_id' => $branch1->id,
            'token_hash' => hash('sha256', 'tok-expiring-soon'),
            'status' => 'pending',
            'sent_count' => 1,
            'last_sent_at' => now(),
            'expires_at' => now()->addHours(12),
        ]);

        SecurityAuditEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'actor_id' => $owner->id,
            'actor_type' => 'user',
            'action' => 'branch.created',
            'resource_type' => 'branch',
            'context' => ['first_name' => 'SecretPatient', 'last_name' => 'ConfidentialOne'],
            'occurred_at' => now(),
        ]);

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        // 1. Default Branch 1 scope on /app/foundation
        $resBranch = $this->get('/app/foundation');
        $resBranch->assertOk();
        $resBranch->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Dashboard')
            ->where('isAdmin', true)
            ->where('dashboard.scope.mode', 'branch')
            ->where('dashboard.scope.branch_id', $branch1->id)
            ->where('dashboard.scope.can_toggle_tenant_scope', true)
            ->where('dashboard.appointments.today_total', 1)
            ->where('dashboard.appointments.confirmed', 1)
            ->where('dashboard.appointments.upcoming_7_days', 1)
            ->where('dashboard.queue.entitled', true)
            ->where('dashboard.queue.waiting', 1)
            ->where('dashboard.queue.in_consultation', 1)
            ->where('dashboard.doctors_and_staff.verified_doctors', 1)
            ->where('dashboard.doctors_and_staff.available_doctors_now', 1)
            ->where('dashboard.collections.entitled', true)
            ->where('dashboard.collections.today_collected', 1500)
            ->where('dashboard.collections.outstanding_balance', 2500)
            ->where('dashboard.collections.open_invoices_count', 1)
            ->where('dashboard.follow_ups.pending_total', 1)
            ->where('dashboard.follow_ups.overdue', 1)
            ->where('dashboard.recent_activity.0.summary', 'New operational branch provisioned')
            ->missing('members')
            ->missing('invitations')
            ->missing('procedureTemplates')
        );

        // Verify zero PHI leakage in response body
        $this->assertStringNotContainsString('SecretPatient', $resBranch->getContent());
        $this->assertStringNotContainsString('ConfidentialOne', $resBranch->getContent());

        // 2. Clinic-wide toggle (/app/admin?scope=tenant) aggregates Branch 1 + Branch 2
        $resTenant = $this->get('/app/admin?scope=tenant');
        $resTenant->assertOk();
        $resTenant->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Dashboard')
            ->where('dashboard.scope.mode', 'tenant')
            ->where('dashboard.appointments.today_total', 2)
            ->where('dashboard.queue.completed_today', 1)
            ->where('dashboard.doctors_and_staff.active_doctors', 2)
            ->where('dashboard.doctors_and_staff.verified_doctors', 1)
            ->where('dashboard.doctors_and_staff.unverified_doctors', 1)
            ->where('dashboard.collections.today_collected', 4500)
            ->where('dashboard.collections.outstanding_balance', 2500)
            ->where('dashboard.follow_ups.pending_total', 2)
            ->where('dashboard.follow_ups.due_today', 1)
        );
    }

    public function test_modular_admin_routes_render_isolated_pages_and_legacy_tab_redirects(): void
    {
        $fx = $this->createMultiBranchProFixture();
        $tenant = $fx['tenant'];
        $branch1 = $fx['branch1'];
        $owner = $fx['owner'];

        ProcedureTemplate::create([
            'tenant_id' => $tenant->id,
            'trigger_keyword' => 'prophy',
            'finding_text' => 'Oral Prophylaxis',
            'default_fee' => 1200.00,
            'is_active' => true,
        ]);

        DataExport::create([
            'tenant_id' => $tenant->id,
            'requested_by_user_id' => $owner->id,
            'status' => 'completed',
            'file_path' => 'exports/test.zip',
            'checksum' => str_repeat('a', 64),
            'file_size_bytes' => 2048,
            'completed_at' => now(),
        ]);

        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->get('/app/admin')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Dashboard')
            ->has('dashboard.appointments')
            ->has('dashboard.queue')
            ->has('dashboard.doctors_and_staff')
            ->has('dashboard.collections')
            ->has('dashboard.follow_ups')
        );

        $this->get('/app/admin/staff')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Staff')
            ->has('members', 5)
            ->has('branches', 2)
            ->missing('dashboard')
        );

        $this->get('/app/admin/team')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Team')
            ->has('members', 5)
            ->has('branches', 2)
            ->missing('dashboard')
            ->missing('exports')
        );

        $this->get('/app/admin/invitations')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Invitations')
            ->has('invitations')
            ->missing('members')
        );

        $this->get('/app/admin/doctors')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Doctors')
            ->has('dentists', 2)
            ->missing('procedureTemplates')
        );

        $this->get('/app/admin/schedules')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Schedules')
            ->has('dentists', 2)
            ->has('scheduleSummary')
            ->has('branches', 2)
        );

        $this->get('/app/admin/staff-matrix')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/StaffMatrix')
            ->has('members', 5)
            ->has('branches', 2)
        );

        $this->get('/app/admin/branches')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Branches')
            ->has('branches', 2)
            ->missing('members')
        );

        $this->get('/app/admin/roles')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Roles')
            ->has('seatGovernance.role_permission_matrix')
            ->missing('members')
        );

        $this->get('/app/admin/reports')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Reports')
            ->has('reports.branch_breakdown', 1)
            ->has('exports', 1)
            ->where('adminPermissions.can_view_reports', true)
        );

        $this->get('/app/admin/reports?scope=tenant')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Reports')
            ->has('reports.branch_breakdown', 2)
        );

        $this->get('/app/admin/settings')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Preferences')
            ->has('procedureTemplates', 1)
            ->where('clinicSettings.operations_mode', 'team_based')
            ->missing('members')
        );

        $this->get('/app/admin/preferences')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Preferences')
            ->has('procedureTemplates', 1)
            ->where('clinicSettings.operations_mode', 'team_based')
            ->missing('members')
        );

        $this->get('/app/admin/exports')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Exports')
            ->has('exports', 1)
            ->where('adminPermissions.can_export_data', true)
        );

        // Legacy query param redirects cleanly
        $this->get('/app/foundation?tab=staff')->assertRedirect('/app/admin/staff');
        $this->get('/app/foundation?tab=team')->assertRedirect('/app/admin/team');
        $this->get('/app/foundation?tab=dentists')->assertRedirect('/app/admin/doctors');
        $this->get('/app/foundation?tab=schedules')->assertRedirect('/app/admin/schedules');
        $this->get('/app/foundation?tab=branches')->assertRedirect('/app/admin/branches');
        $this->get('/app/foundation?tab=reports')->assertRedirect('/app/admin/reports');
        $this->get('/app/foundation?tab=settings')->assertRedirect('/app/admin/settings');
        $this->get('/app/foundation?tab=exports')->assertRedirect('/app/admin/exports');
    }

    public function test_rbac_blocks_non_admins_and_restricts_branch_admin_cross_branch_and_exports(): void
    {
        $fx = $this->createMultiBranchProFixture();
        $tenant = $fx['tenant'];
        $branch1 = $fx['branch1'];
        $branch2 = $fx['branch2'];
        $staff = $fx['staff'];
        $verifiedDoc = $fx['verifiedDoc'];
        $branchAdmin = $fx['branchAdmin'];

        $modules = [
            '/app/admin/staff',
            '/app/admin/team',
            '/app/admin/invitations',
            '/app/admin/doctors',
            '/app/admin/schedules',
            '/app/admin/staff-matrix',
            '/app/admin/branches',
            '/app/admin/roles',
            '/app/admin/reports',
            '/app/admin/settings',
            '/app/admin/preferences',
            '/app/admin/exports',
        ];

        // Staff and Doctor are forbidden from every modular admin route
        foreach ([$staff, $verifiedDoc] as $nonAdmin) {
            $this->actingAs($nonAdmin)->withSession([
                'active_tenant_id' => $tenant->id,
                'active_branch_id' => $branch1->id,
            ]);

            foreach ($modules as $uri) {
                $this->get($uri)->assertForbidden();
            }

            // /app/foundation renders non-admin safe overview with zero dashboard data
            $this->get('/app/foundation')->assertOk()->assertInertia(fn (Assert $p) => $p
                ->component('Foundation/Index')
                ->where('isAdmin', false)
                ->where('dashboard', null)
            );
        }

        // Branch admin can inspect Branch 1 only, cannot toggle tenant scope or access Branch 2 or Exports
        $this->actingAs($branchAdmin)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->get('/app/foundation')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->where('isAdmin', true)
            ->where('dashboard.scope.can_toggle_tenant_scope', false)
            ->has('branches', 1)
        );

        $this->get('/app/admin?scope=tenant')->assertForbidden();
        $this->get("/app/admin?branch_id={$branch2->id}")->assertForbidden();
        $this->get('/app/admin/exports')->assertForbidden();
        $this->get('/app/admin/team')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->component('Admin/Team')
            // Unverified doc is exclusively in Branch 2 so hidden from Branch 1 manager
            ->has('members', 4)
        );
    }

    public function test_starter_plan_gates_queue_and_collections_metrics_and_expired_enforces_readonly(): void
    {
        $starterTenant = Tenant::create([
            'name' => 'Starter Smile Clinic',
            'slug' => 'starter-smile-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $starterTenant->id,
            'plan_code' => 'clinic-starter',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(2),
            'expires_at' => now()->addDays(28),
            'entitlements' => ['max_users' => 5, 'max_doctors' => 2, 'max_branches' => 1],
            'subscription_version' => 1,
        ]);
        $starterBranch = Branch::create([
            'tenant_id' => $starterTenant->id,
            'name' => 'Starter Main',
            'slug' => 'starter-main',
            'status' => 'active',
        ]);
        $starterOwner = $this->makeUser('Starter', 'Owner', 'admin', 'starterowner');
        TenantMembership::create([
            'tenant_id' => $starterTenant->id,
            'user_id' => $starterOwner->id,
            'role' => 'org_owner',
            'primary_branch_id' => $starterBranch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $starterTenant->id,
            'branch_id' => $starterBranch->id,
            'user_id' => $starterOwner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->actingAs($starterOwner)->withSession([
            'active_tenant_id' => $starterTenant->id,
            'active_branch_id' => $starterBranch->id,
        ]);

        $this->get('/app/admin')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->where('dashboard.queue.entitled', false)
            ->where('dashboard.collections.entitled', false)
            ->where('seatGovernance.plan_code', 'clinic-starter')
        );

        // Expired Clinic B: read-only GET works, write permissions false, exports allowed
        $fx = $this->createMultiBranchProFixture();
        $expiredSub = TenantSubscription::where('tenant_id', $fx['tenant']->id)->first();
        $expiredSub->update([
            'status' => SubscriptionState::EXPIRED,
            'expires_at' => now()->subDays(3),
            'grace_period_ends_at' => now()->subDay(),
        ]);

        $this->actingAs($fx['owner'])->withSession([
            'active_tenant_id' => $fx['tenant']->id,
            'active_branch_id' => $fx['branch1']->id,
        ]);

        $this->get('/app/foundation')->assertOk()->assertInertia(fn (Assert $p) => $p
            ->where('adminPermissions.can_invite_staff', false)
            ->where('adminPermissions.can_create_branches', false)
            ->where('adminPermissions.can_manage_team', false)
            ->where('adminPermissions.can_export_data', true)
            ->where('dashboard.alerts.0.id', 'subscription-read-only')
        );

        $this->get('/app/admin/exports')->assertOk();
    }

    public function test_branch_admin_and_cross_tenant_idor_and_self_escalation_are_blocked(): void
    {
        $fx = $this->createMultiBranchProFixture();
        $tenant = $fx['tenant'];
        $branch1 = $fx['branch1'];
        $branch2 = $fx['branch2'];
        $owner = $fx['owner'];
        $branchAdmin = $fx['branchAdmin'];
        $staff = $fx['staff'];
        $unverifiedDoc = $fx['unverifiedDoc'];

        // Second completely separate clinic for cross-tenant IDOR verification
        $otherTenant = Tenant::create([
            'name' => 'External Smile Studio',
            'slug' => 'external-smile-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $otherBranch = Branch::create([
            'tenant_id' => $otherTenant->id,
            'name' => 'External Main',
            'slug' => 'external-main',
            'status' => 'active',
        ]);
        $otherDoc = $this->makeUser('External', 'Doc', 'doctor', 'extdoc');
        TenantMembership::create([
            'tenant_id' => $otherTenant->id,
            'user_id' => $otherDoc->id,
            'role' => 'doctor',
            'primary_branch_id' => $otherBranch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // Seed branch-scoped security audit events on Branch 1 vs Branch 2
        SecurityAuditEvent::create([
            'tenant_id' => $tenant->id,
            'actor_type' => 'user',
            'actor_id' => $owner->id,
            'action' => 'branch1.audit.marker',
            'resource_type' => 'branch',
            'resource_id' => (string) $branch1->id,
            'context' => ['branch_id' => $branch1->id],
            'occurred_at' => now(),
        ]);
        SecurityAuditEvent::create([
            'tenant_id' => $tenant->id,
            'actor_type' => 'user',
            'actor_id' => $owner->id,
            'action' => 'branch2.audit.marker',
            'resource_type' => 'branch',
            'resource_id' => (string) $branch2->id,
            'context' => ['branch_id' => $branch2->id],
            'occurred_at' => now(),
        ]);

        // 1. Branch Manager cannot access tenant-wide settings/preferences or tenant-scoped reports
        $this->actingAs($branchAdmin)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->get('/app/admin/settings')->assertForbidden();
        $this->get('/app/admin/preferences')->assertForbidden();
        $this->post('/app/foundation/preferences', ['operations_mode' => 'solo'])->assertForbidden();
        $this->get('/app/admin/reports?scope=tenant')->assertForbidden();

        // Branch Manager cannot modify members exclusively outside their branch, promote org_owner,
        // assign staff into another branch, or edit schedule in Branch 2.
        $this->patchJson("/app/foundation/members/{$unverifiedDoc->id}", [
            'role' => 'staff',
        ])->assertForbidden();

        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $staff->id,
            'branch_id' => $branch2->id,
            'assigned' => true,
            'role' => 'staff',
        ])->assertForbidden();

        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $owner->id,
            'branch_id' => $branch1->id,
            'assigned' => true,
            'role' => 'staff',
        ])->assertForbidden();

        $this->postJson("/app/foundation/dentists/{$unverifiedDoc->id}/schedule", [
            'branch_id' => $branch2->id,
            'mon_working' => true,
            'mon_start' => '09:00',
            'mon_end' => '17:00',
            'tue_working' => true,
            'tue_start' => '09:00',
            'tue_end' => '17:00',
            'wed_working' => true,
            'wed_start' => '09:00',
            'wed_end' => '17:00',
            'thu_working' => true,
            'thu_start' => '09:00',
            'thu_end' => '17:00',
            'fri_working' => true,
            'fri_start' => '09:00',
            'fri_end' => '17:00',
            'sat_working' => false,
            'sat_start' => '09:00',
            'sat_end' => '13:00',
            'sun_working' => false,
            'sun_start' => '09:00',
            'sun_end' => '12:00',
        ])->assertForbidden();

        // Branch Manager audit trail is filtered strictly to authorized branches
        $this->get('/app/audit-logs')->assertOk()->assertInertia(function (Assert $page) {
            $events = collect($page->toArray()['props']['events'] ?? []);
            $this->assertTrue($events->contains(fn ($e) => ($e['action'] ?? null) === 'branch1.audit.marker'));
            $this->assertFalse($events->contains(fn ($e) => ($e['action'] ?? null) === 'branch2.audit.marker'));
        });

        // Self-modification blocked
        $this->patchJson("/app/foundation/members/{$branchAdmin->id}", [
            'role' => 'admin',
        ])->assertForbidden();

        // 2. Org Owner cannot IDOR mutate users belonging to another tenant
        $this->actingAs($owner)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->patchJson("/app/foundation/members/{$otherDoc->id}", ['role' => 'staff'])->assertNotFound();
        $this->postJson("/app/foundation/dentists/{$otherDoc->id}/credentials", [
            'license_number' => 'IDOR-999',
        ])->assertForbidden();
        $this->postJson("/app/foundation/dentists/{$otherDoc->id}/verify", [])->assertForbidden();
        $this->postJson("/app/foundation/dentists/{$otherDoc->id}/revoke", ['reason' => 'test'])->assertForbidden();
        $this->postJson('/app/foundation/staff/assign-branch', [
            'user_id' => $otherDoc->id,
            'branch_id' => $branch1->id,
            'assigned' => true,
            'role' => 'doctor',
        ])->assertForbidden();
    }

    public function test_stale_session_role_revocation_and_platform_operator_isolation_on_admin_and_audit_routes(): void
    {
        $fx = $this->createMultiBranchProFixture();
        $tenant = $fx['tenant'];
        $branch1 = $fx['branch1'];
        $branchAdmin = $fx['branchAdmin'];

        $this->actingAs($branchAdmin)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->get('/app/admin/staff')->assertOk();
        $this->get('/app/audit-logs')->assertOk();

        // Revoke membership mid-session: even though session stays logged in, admin & audit access stop immediately
        TenantMembership::where('tenant_id', $tenant->id)
            ->where('user_id', $branchAdmin->id)
            ->update(['status' => 'suspended']);

        $this->get('/app/admin/staff')->assertForbidden();
        $this->get('/app/audit-logs')->assertForbidden();
        $this->postJson('/app/foundation/invitations', [
            'email' => 'revoked-invite@dentra-test.ph',
            'role' => 'staff',
            'branch_id' => $branch1->id,
        ])->assertForbidden();

        // Platform Operator must never enter tenant Clinic Admin or Audit Logs routes
        $platformOp = $this->makeUser('Central', 'Operator', 'system', 'sysop');
        $platformOp->forceFill(['is_platform_operator' => true])->save();

        $this->actingAs($platformOp)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch1->id,
        ]);

        $this->get('/app/admin')->assertForbidden();
        $this->get('/app/admin/staff')->assertForbidden();
        $this->get('/app/admin/reports')->assertForbidden();
        $this->get('/app/audit-logs')->assertForbidden();
    }
}
