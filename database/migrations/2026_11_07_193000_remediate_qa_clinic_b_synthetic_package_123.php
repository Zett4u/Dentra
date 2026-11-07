<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const CLINIC_B_ORG_UUID = '15fba33b-edc5-4112-b139-944f19005790';

    /**
     * Targeted, reversible QA-only data migration for Clinic B (15fba33b-edc5-4112-b139-944f19005790).
     * Replaces the synthetic un-enrolled QA package "123" (contract_amount = 1.00) with a
     * realistic historical dental package without modifying any enrolled patient contracts
     * or unrelated clinic data.
     */
    public function up(): void
    {
        if (app()->environment('production')) {
            return;
        }

        if (! Schema::hasTable('tenants') || ! Schema::hasTable('clinic_packages')) {
            return;
        }

        $clinicBTenantId = DB::table('tenants')
            ->where('xoftware_org_id', self::CLINIC_B_ORG_UUID)
            ->value('id');

        if (! $clinicBTenantId) {
            return;
        }

        $syntheticPackage = DB::table('clinic_packages')
            ->where('tenant_id', $clinicBTenantId)
            ->where('package_name', '123')
            ->where('contract_amount', 1.00)
            ->first();

        if (! $syntheticPackage) {
            return;
        }

        $enrollmentCount = Schema::hasTable('patient_packages')
            ? DB::table('patient_packages')->where('package_id', $syntheticPackage->id)->count()
            : 0;

        // Guardrail: never overwrite a package that has historical patient contract enrollments.
        if ($enrollmentCount > 0) {
            return;
        }

        DB::table('clinic_packages')
            ->where('id', $syntheticPackage->id)
            ->where('tenant_id', $clinicBTenantId)
            ->update([
                'package_name' => 'Comprehensive Orthodontic Metal Braces (Upper & Lower)',
                'payment_type' => 'Installment',
                'discount_percent' => 0.00,
                'contract_amount' => 45000.00,
                'status' => 'ACTIVE',
                'updated_at' => now(),
            ]);
    }

    /**
     * Reverse the QA-only data remediation if needed.
     */
    public function down(): void
    {
        if (app()->environment('production')) {
            return;
        }

        if (! Schema::hasTable('tenants') || ! Schema::hasTable('clinic_packages')) {
            return;
        }

        $clinicBTenantId = DB::table('tenants')
            ->where('xoftware_org_id', self::CLINIC_B_ORG_UUID)
            ->value('id');

        if (! $clinicBTenantId) {
            return;
        }

        $remediatedPackage = DB::table('clinic_packages')
            ->where('tenant_id', $clinicBTenantId)
            ->where('package_name', 'Comprehensive Orthodontic Metal Braces (Upper & Lower)')
            ->where('contract_amount', 45000.00)
            ->first();

        if (! $remediatedPackage) {
            return;
        }

        $enrollmentCount = Schema::hasTable('patient_packages')
            ? DB::table('patient_packages')->where('package_id', $remediatedPackage->id)->count()
            : 0;

        if ($enrollmentCount > 0) {
            return;
        }

        DB::table('clinic_packages')
            ->where('id', $remediatedPackage->id)
            ->where('tenant_id', $clinicBTenantId)
            ->update([
                'package_name' => '123',
                'payment_type' => 'Installment',
                'discount_percent' => 0.00,
                'contract_amount' => 1.00,
                'status' => 'ACTIVE',
                'updated_at' => now(),
            ]);
    }
};

