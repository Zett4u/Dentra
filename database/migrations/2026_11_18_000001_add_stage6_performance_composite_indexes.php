<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Stage 6 (`S6-P1-06` / `DB-04` / `PERF-09`):
     * Additive, idempotent composite indexes for hot Billing, Follow-Up, Clinical Ledger,
     * Appointment No-Show, and Payment lookup paths, plus safe removal of the redundant
     * duplicate `patients(tenant_id, email_lookup_hmac)` secondary index.
     */
    public function up(): void
    {
        $this->addIndexIfMissing(
            'notification_deliveries',
            ['tenant_id', 'resource_type', 'resource_id', 'id'],
            'idx_nd_tenant_res_type_id'
        );

        $this->addIndexIfMissing(
            'notification_deliveries',
            ['tenant_id', 'channel', 'branch_id', 'id'],
            'idx_nd_tenant_channel_branch_id'
        );

        $this->addIndexIfMissing(
            'patient_visits',
            ['tenant_id', 'appointment_id', 'status'],
            'idx_visits_tenant_appt_status'
        );

        $this->addIndexIfMissing(
            'invoices',
            ['tenant_id', 'branch_id', 'invoice_status', 'payment_status', 'id'],
            'idx_inv_tenant_branch_status_id'
        );

        $this->addIndexIfMissing(
            'patient_packages',
            ['tenant_id', 'branch_id', 'status', 'id'],
            'idx_pat_pkg_tenant_branch_status_id'
        );

        $this->addIndexIfMissing(
            'package_payments',
            ['tenant_id', 'invoice_id'],
            'idx_pkg_pay_tenant_invoice'
        );

        $this->addIndexIfMissing(
            'appointments',
            ['tenant_id', 'branch_id', 'status', 'appointment_day'],
            'idx_appt_tenant_branch_status_day'
        );

        $this->addIndexIfMissing(
            'visit_treatment_ledgers',
            ['tenant_id', 'visit_id', 'is_deleted', 'sort_order'],
            'idx_vtl_tenant_visit_del_sort'
        );

        $this->addIndexIfMissing(
            'payment_transactions',
            ['tenant_id', 'reference_number'],
            'idx_pay_tx_tenant_reference'
        );

        // Drop redundant non-unique duplicate index ONLY when another index on
        // (tenant_id, email_lookup_hmac) — e.g. uq_patients_tenant_email_hmac — exists.
        if (
            Schema::hasTable('patients')
            && Schema::hasIndex('patients', 'idx_patients_tenant_email_hmac')
            && $this->hasOtherIndexOnColumns('patients', 'idx_patients_tenant_email_hmac', ['tenant_id', 'email_lookup_hmac'])
        ) {
            Schema::table('patients', function (Blueprint $table): void {
                $table->dropIndex('idx_patients_tenant_email_hmac');
            });
        }
    }

    public function down(): void
    {
        if (
            Schema::hasTable('patients')
            && Schema::hasColumns('patients', ['tenant_id', 'email_lookup_hmac'])
            && ! Schema::hasIndex('patients', 'idx_patients_tenant_email_hmac')
        ) {
            Schema::table('patients', function (Blueprint $table): void {
                $table->index(['tenant_id', 'email_lookup_hmac'], 'idx_patients_tenant_email_hmac');
            });
        }

        $this->dropIndexIfPresent('payment_transactions', 'idx_pay_tx_tenant_reference');
        $this->dropIndexIfPresent('visit_treatment_ledgers', 'idx_vtl_tenant_visit_del_sort');
        $this->dropIndexIfPresent('appointments', 'idx_appt_tenant_branch_status_day');
        $this->dropIndexIfPresent('package_payments', 'idx_pkg_pay_tenant_invoice');
        $this->dropIndexIfPresent('patient_packages', 'idx_pat_pkg_tenant_branch_status_id');
        $this->dropIndexIfPresent('invoices', 'idx_inv_tenant_branch_status_id');
        $this->dropIndexIfPresent('patient_visits', 'idx_visits_tenant_appt_status');
        $this->dropIndexIfPresent('notification_deliveries', 'idx_nd_tenant_channel_branch_id');
        $this->dropIndexIfPresent('notification_deliveries', 'idx_nd_tenant_res_type_id');
    }

    /**
     * @param  list<string>  $columns
     */
    private function addIndexIfMissing(string $table, array $columns, string $indexName): void
    {
        if (! Schema::hasTable($table) || ! Schema::hasColumns($table, $columns)) {
            return;
        }

        if (Schema::hasIndex($table, $indexName) || Schema::hasIndex($table, $columns)) {
            return;
        }

        Schema::table($table, function (Blueprint $blueprint) use ($columns, $indexName): void {
            $blueprint->index($columns, $indexName);
        });
    }

    private function dropIndexIfPresent(string $table, string $indexName): void
    {
        if (! Schema::hasTable($table) || ! Schema::hasIndex($table, $indexName)) {
            return;
        }

        Schema::table($table, function (Blueprint $blueprint) use ($indexName): void {
            $blueprint->dropIndex($indexName);
        });
    }

    /**
     * @param  list<string>  $expectedColumns
     */
    private function hasOtherIndexOnColumns(string $table, string $excludedIndexName, array $expectedColumns): bool
    {
        foreach (Schema::getIndexes($table) as $index) {
            $name = (string) ($index['name'] ?? '');
            $columns = array_values(array_map('strval', $index['columns'] ?? []));

            if ($name !== $excludedIndexName && $columns === $expectedColumns) {
                return true;
            }
        }

        return false;
    }
};
