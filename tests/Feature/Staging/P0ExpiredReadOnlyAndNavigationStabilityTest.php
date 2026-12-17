<?php

namespace Tests\Feature\Staging;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class P0ExpiredReadOnlyAndNavigationStabilityTest extends TestCase
{
    use RefreshDatabase;

    public function test_expired_clinic_b_effective_access_and_historical_patient_directory_continuity(): void
    {
        [$tenantB, $branchB, $ownerB, $staffB, $patientB] = $this->seedExpiredClinicBFixture();

        // 1. Follow-Up Center loads cleanly in read-only mode
        $followUpResponse = $this->actingAs($ownerB)
            ->withSession([
                'active_tenant_id' => $tenantB->id,
                'active_branch_id' => $branchB->id,
            ])
            ->get('/app/follow-ups');

        $followUpResponse->assertOk();
        $followUpResponse->assertInertia(fn (AssertableInertia $page) => $page
            ->component('FollowUp/Index')
            ->where('isReadOnly', true)
            ->where('effectiveAccess.is_read_only', true)
            ->where('effectiveAccess.modules.patients', true)
            ->where('effectiveAccess.modules.follow_up', true)
            ->where('effectiveAccess.modules.billing', true)
            ->where('effectiveAccess.modules.packages', true)
            ->where('effectiveAccess.modules.admin', true)
            ->where('effectiveAccess.modules.audit', true)
            ->where('effectiveAccess.actions.canCreate', false)
            ->where('effectiveAccess.actions.canSend', false)
            ->where('tenant.slug', $tenantB->slug)
            ->where('branch.timezone', 'Asia/Manila')
        );

        // 2. Navigating from Follow-Up Center to Patient Directory (/app/patients) succeeds (200 OK) in read-only mode
        $patientsResponse = $this->actingAs($ownerB)
            ->withSession([
                'active_tenant_id' => $tenantB->id,
                'active_branch_id' => $branchB->id,
            ])
            ->get('/app/patients');

        $patientsResponse->assertOk();
        $patientsResponse->assertInertia(fn (AssertableInertia $page) => $page
            ->component('Patients/RegistryShell')
            ->where('effectiveAccess.is_read_only', true)
            ->where('effectiveAccess.modules.patients', true)
            ->where('effectiveAccess.actions.canCreatePatient', false)
        );

        // 3. Direct browser navigation to /app/patients/{id} renders the canonical Patients/Workspace
        $directProfileResponse = $this->actingAs($ownerB)
            ->withSession([
                'active_tenant_id' => $tenantB->id,
                'active_branch_id' => $branchB->id,
            ])
            ->get("/app/patients/{$patientB->id}");

        $directProfileResponse->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Patients/Workspace')
                ->where('patient.id', $patientB->id)
                ->where('patient.chart_number', $patientB->chart_number)
            );

        // 4. JSON fetch to /app/patients/{id} still returns JSON patient profile for drawers
        $jsonProfileResponse = $this->actingAs($ownerB)
            ->withSession([
                'active_tenant_id' => $tenantB->id,
                'active_branch_id' => $branchB->id,
            ])
            ->getJson("/app/patients/{$patientB->id}");

        $jsonProfileResponse->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('patient.id', $patientB->id)
            ->assertJsonPath('patient.chart_number', $patientB->chart_number);
    }

    public function test_expired_clinic_b_blocks_all_billing_package_and_followup_mutations_with_zero_side_effects(): void
    {
        Mail::fake();

        [$tenantB, $branchB, $ownerB, $staffB, $patientB, $invoiceB, $packageB] = $this->seedExpiredClinicBFixture();

        $session = [
            'active_tenant_id' => $tenantB->id,
            'active_branch_id' => $branchB->id,
        ];

        $initialPackageCount = ClinicPackage::withoutGlobalScopes()->where('tenant_id', $tenantB->id)->count();
        $initialPaymentCount = PaymentTransaction::withoutGlobalScopes()->where('tenant_id', $tenantB->id)->count();

        // 1. Create Clinic Package -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Forbidden Expired Package',
                'payment_type' => 'Installment',
                'discount_percent' => 0,
                'contract_amount' => 15000,
            ])
            ->assertStatus(403);

        // 2. Update Clinic Package -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->putJson("/app/billing/packages/{$packageB->id}", [
                'package_name' => 'Tampered Package Name',
                'payment_type' => 'Full Payment',
                'discount_percent' => 10,
                'contract_amount' => 99999,
            ])
            ->assertStatus(403);

        // 3. Archive Clinic Package -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->postJson("/app/billing/packages/{$packageB->id}/archive")
            ->assertStatus(403);

        // 4. Record Invoice Payment -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->postJson("/app/billing/invoices/{$invoiceB->id}/payments", [
                'amount' => 500,
                'payment_method' => 'cash',
                'reason' => 'Attempted payment while expired',
            ])
            ->assertStatus(403);

        // 5. Void Invoice -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->postJson("/app/billing/invoices/{$invoiceB->id}/void", [
                'reason' => 'Attempted void while expired',
                'action_type' => 'void',
            ])
            ->assertStatus(403);

        // 6. Email Receipt -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->postJson("/app/billing/invoices/{$invoiceB->id}/email-receipt")
            ->assertStatus(403);

        // 7. Follow-Up Reminder -> 403
        $this->actingAs($ownerB)->withSession($session)
            ->postJson("/app/follow-ups/{$patientB->id}/remind", [
                'target_type' => 'patient',
                'target_id' => $patientB->id,
                'channel' => 'email',
            ])
            ->assertStatus(403);

        // Assert ZERO database mutations and ZERO outbound emails
        $this->assertSame($initialPackageCount, ClinicPackage::withoutGlobalScopes()->where('tenant_id', $tenantB->id)->count());
        $this->assertSame($initialPaymentCount, PaymentTransaction::withoutGlobalScopes()->where('tenant_id', $tenantB->id)->count());
        $this->assertSame('Comprehensive Orthodontic Metal Braces (Upper & Lower)', $packageB->fresh()->package_name);
        $this->assertSame('ACTIVE', $packageB->fresh()->status);
        $this->assertSame('finalized', $invoiceB->fresh()->invoice_status);
        Mail::assertNothingSent();
        Mail::assertNothingQueued();
    }

    public function test_navigation_sidebar_modules_remain_identical_across_all_authorized_page_transitions(): void
    {
        [$tenantB, $branchB, $ownerB] = $this->seedExpiredClinicBFixture();

        $routes = [
            '/app/foundation',
            '/app/staff/dashboard',
            '/app/calendar',
            '/app/patients',
            '/app/billing',
            '/app/admin/packages-services',
            '/app/follow-ups',
            '/app/audit-logs',
        ];

        $baselineModules = null;

        foreach ($routes as $route) {
            $response = $this->actingAs($ownerB)
                ->withSession([
                    'active_tenant_id' => $tenantB->id,
                    'active_branch_id' => $branchB->id,
                ])
                ->get($route);

            $response->assertOk();
            $props = $response->viewData('page')['props'];

            $this->assertNotEmpty($props['tenant']['slug'] ?? null, "Route {$route} overwrote shared tenant.slug");
            $this->assertNotEmpty($props['branch']['timezone'] ?? null, "Route {$route} overwrote shared branch.timezone");
            $this->assertIsArray($props['effectiveAccess']['modules'] ?? null, "Route {$route} missing effectiveAccess.modules");

            if ($baselineModules === null) {
                $baselineModules = $props['effectiveAccess']['modules'];
            } else {
                $this->assertSame(
                    $baselineModules,
                    $props['effectiveAccess']['modules'],
                    "Sidebar module visibility changed unexpectedly on route {$route}"
                );
            }
        }
    }

    public function test_starter_clinic_c_consistently_restricts_pro_modules_without_sidebar_leaks(): void
    {
        $tenantC = Tenant::create([
            'xoftware_org_id' => '04d2d345-7ac6-42da-acc5-07ab2a599f4a',
            'name' => 'DENTRA QA Clinic C',
            'slug' => 'dentra-qa-clinic-c',
            'status' => 'active',
            'operations_mode' => 'team_based',
        ]);

        $branchC = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $tenantC->id,
            'name' => 'DENTRA QA Clinic C - Cebu Express',
            'slug' => 'dentra-qa-clinic-c-main',
            'status' => 'active',
        ]);

        TenantSubscription::withoutGlobalScopes()->create([
            'tenant_id' => $tenantC->id,
            'plan_code' => 'clinic-starter',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['appointments', 'patients'],
            'last_synced_at' => now(),
            'subscription_version' => 1,
        ]);

        $ownerC = new User([
            'first_name' => 'Dr. Manuel',
            'last_name' => 'Roxas',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('password'),
        ]);
        $ownerC->setEmailAddress('qa.owner.clinicc@qa.staging.xoftwarex.com');
        $ownerC->save();

        TenantMembership::withoutGlobalScopes()->create([
            'tenant_id' => $tenantC->id,
            'user_id' => $ownerC->id,
            'role' => 'admin',
            'staff_category' => 'admin',
            'primary_branch_id' => $branchC->id,
            'status' => 'active',
        ]);

        BranchMembership::withoutGlobalScopes()->create([
            'tenant_id' => $tenantC->id,
            'branch_id' => $branchC->id,
            'user_id' => $ownerC->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        foreach (['/app/foundation', '/app/calendar', '/app/patients', '/app/follow-ups', '/app/audit-logs'] as $route) {
            $response = $this->actingAs($ownerC)
                ->withSession([
                    'active_tenant_id' => $tenantC->id,
                    'active_branch_id' => $branchC->id,
                ])
                ->get($route);

            $response->assertOk();
            $modules = $response->viewData('page')['props']['effectiveAccess']['modules'];

            // Starter plan must never leak Pro-only modules (reception, dcc, packages, billing) on any route
            $this->assertFalse($modules['reception'], "Pro module reception leaked on {$route}");
            $this->assertFalse($modules['dcc'], "Pro module dcc leaked on {$route}");
            $this->assertFalse($modules['packages'], "Pro module packages leaked on {$route}");
            $this->assertFalse($modules['billing'], "Pro module billing leaked on {$route}");

            // Starter-authorized modules remain consistently visible across all transitions
            $this->assertTrue($modules['dashboard'], "Starter module dashboard disappeared on {$route}");
            $this->assertTrue($modules['calendar'], "Starter module calendar disappeared on {$route}");
            $this->assertTrue($modules['patients'], "Starter module patients disappeared on {$route}");
            $this->assertTrue($modules['follow_up'], "Starter module follow_up disappeared on {$route}");
            $this->assertTrue($modules['admin'], "Starter module admin disappeared on {$route}");
            $this->assertTrue($modules['audit'], "Starter module audit disappeared on {$route}");
        }
    }

    /**
     * @return array{0: Tenant, 1: Branch, 2: User, 3: User, 4: Patient, 5: Invoice, 6: ClinicPackage}
     */
    private function seedExpiredClinicBFixture(): array
    {
        $tenantB = Tenant::create([
            'xoftware_org_id' => '15fba33b-edc5-4112-b139-944f19005790',
            'name' => 'DENTRA QA Clinic B',
            'slug' => 'dentra-qa-clinic-b',
            'status' => 'active',
            'operations_mode' => 'team_based',
        ]);

        $branchB = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'name' => 'DENTRA QA Clinic B - BGC Center',
            'slug' => 'dentra-qa-clinic-b-main',
            'status' => 'active',
        ]);

        TenantSubscription::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::EXPIRED,
            'effective_from' => now()->subDays(45),
            'expires_at' => now()->subDays(15),
            'grace_period_ends_at' => now()->subDays(1),
            'entitlements' => ['appointments', 'patients', 'emr', 'clinic_billing', 'queue', 'follow_up', 'reports', 'data_export'],
            'last_synced_at' => now(),
            'subscription_version' => 1,
        ]);

        $ownerB = new User([
            'first_name' => 'Dr. Victoria',
            'last_name' => 'Reyes',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('password'),
        ]);
        $ownerB->setEmailAddress('qa.owner.clinicb@qa.staging.xoftwarex.com');
        $ownerB->save();

        $staffB = new User([
            'first_name' => 'Gregoria',
            'last_name' => 'De Jesus',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('password'),
        ]);
        $staffB->setEmailAddress('qa.staff.clinicb@qa.staging.xoftwarex.com');
        $staffB->save();

        foreach ([
            [$ownerB, 'admin', 'admin', 'branch_admin'],
            [$staffB, 'staff', 'receptionist', 'staff'],
        ] as [$u, $tRole, $cat, $bRole]) {
            TenantMembership::withoutGlobalScopes()->create([
                'tenant_id' => $tenantB->id,
                'user_id' => $u->id,
                'role' => $tRole,
                'staff_category' => $cat,
                'primary_branch_id' => $branchB->id,
                'status' => 'active',
            ]);

            BranchMembership::withoutGlobalScopes()->create([
                'tenant_id' => $tenantB->id,
                'branch_id' => $branchB->id,
                'user_id' => $u->id,
                'role' => $bRole,
                'status' => 'active',
            ]);
        }

        $patientB = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'chart_number' => 'QA-B-0001',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1988-04-12',
            'gender' => 'male',
            'status' => 'active',
        ]);

        PatientBranchAssignment::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'patient_id' => $patientB->id,
            'branch_id' => $branchB->id,
            'assignment_type' => 'primary',
            'assigned_at' => now()->subDays(30),
        ]);

        $invoiceB = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'patient_id' => $patientB->id,
            'doctor_id' => $ownerB->id,
            'invoice_number' => 'INV-QA-B-0001',
            'invoice_status' => 'finalized',
            'payment_status' => 'partial',
            'subtotal' => 2200.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 2200.00,
            'amount_paid' => 1000.00,
            'balance_due' => 1200.00,
            'created_by_user_id' => $staffB->id,
            'finalized_at' => now()->subDays(20),
        ]);

        $packageB = ClinicPackage::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'package_name' => 'Comprehensive Orthodontic Metal Braces (Upper & Lower)',
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 45000.00,
            'status' => 'ACTIVE',
            'created_by_user_id' => $ownerB->id,
        ]);

        return [$tenantB, $branchB, $ownerB, $staffB, $patientB, $invoiceB, $packageB];
    }
}
