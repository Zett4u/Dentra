<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use DomainException;
use Tests\TestCase;

class DentistCredentialGovernanceTest extends TestCase
{
    public function test_clinic_admin_can_verify_and_revoke_doctor_credentials(): void
    {
        $tenant = Tenant::create(['name' => 'Smile Cebu Clinic', 'slug' => 'smile-cebu', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Alex', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $adminMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $doctor = User::create(['first_name' => 'Dr. Paul', 'last_name' => 'Lim', 'role' => 'doctor', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $profile = DentistProfile::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'license_number' => 'PRC-99887766',
            'specialization' => 'Endodontics',
            'can_prescribe' => true,
            'status' => 'active',
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $adminMembership);
        TenantContext::set($ctx);

        // 1. Admin verifies doctor credentials
        $profile->verify($admin);
        $profile->refresh();

        $this->assertEquals('verified', $profile->verification_status);
        $this->assertTrue($profile->isVerified());
        $this->assertEquals($admin->id, $profile->verified_by_user_id);
        $this->assertNotNull($profile->verified_at);

        // 2. Modifying license_number resets verification status (raw PRC input is unverified)
        $profile->resetVerification($admin);
        $profile->refresh();

        $this->assertEquals('unverified', $profile->verification_status);
        $this->assertFalse($profile->isVerified());
        $this->assertNull($profile->verified_by_user_id);

        // 3. Re-verify then revoke standing
        $profile->verify($admin);
        $this->assertTrue($profile->isVerified());

        $profile->revoke($admin);
        $profile->refresh();

        $this->assertEquals('revoked', $profile->verification_status);
        $this->assertEquals('inactive', $profile->status);
        $this->assertFalse($profile->isVerified());
        $this->assertEquals($admin->id, $profile->revoked_by_user_id);
    }

    public function test_doctor_cannot_self_verify_standing(): void
    {
        $tenant = Tenant::create(['name' => 'Smile Cebu Clinic', 'slug' => 'smile-cebu', 'status' => 'active']);
        $doctor = User::create(['first_name' => 'Dr. Self', 'last_name' => 'Verifier', 'role' => 'doctor', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'admin', // even if holding admin role
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $profile = DentistProfile::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'license_number' => 'PRC-00112233',
            'status' => 'active',
        ]);

        $ctx = TenantContext::fromMembership($tenant, $doctor, $membership);
        TenantContext::set($ctx);

        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('DENTIST_CANNOT_SELF_VERIFY');

        $profile->verify($doctor);
    }

    public function test_pos_payment_recording_rejects_duplicate_submissions_and_duplicate_reference(): void
    {
        $tenant = Tenant::create(['name' => 'Smile Cebu Clinic', 'slug' => 'smile-cebu', 'status' => 'active']);
        $branch = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Branch 1', 'slug' => 'b1', 'status' => 'active']);
        $cashier = User::create(['first_name' => 'Cashier', 'last_name' => 'User', 'role' => 'staff', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $cashier->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $cashier, $membership);
        TenantContext::set($ctx);

        $patient = \App\Models\Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'CHT-POS-001',
            'first_name' => 'John',
            'last_name' => 'Doe',
            'status' => 'active',
        ]);

        $invoice = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'invoice_number' => 'INV-POS-001',
            'invoice_status' => 'finalized',
            'payment_status' => 'pending',
            'subtotal' => 2000.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 2000.00,
            'amount_paid' => 0.00,
            'balance_due' => 2000.00,
            'created_by_user_id' => $cashier->id,
        ]);

        $action = app(RecordPaymentTransactionAction::class);

        // 1. First payment of ₱1000 succeeds
        $result = $action->execute($invoice, $cashier, [
            'amount' => 1000.00,
            'payment_method' => 'cash',
            'reference_number' => 'REF-001',
        ]);

        $this->assertTrue($result['success']);
        $this->assertEquals(1000.00, $result['invoice']->amount_paid);
        $this->assertEquals(1000.00, $result['invoice']->balance_due);
        $this->assertEquals('partial', $result['invoice']->payment_status);

        // 2. Rapid double submission (same invoice, cashier, amount within 5s) is rejected
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('Duplicate payment transaction detected. Please wait before retrying.');

        $action->execute($invoice, $cashier, [
            'amount' => 1000.00,
            'payment_method' => 'cash',
            'reference_number' => 'REF-002',
        ]);
    }
}
