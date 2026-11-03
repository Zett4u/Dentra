<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * S1-11.2: Clinic Packages, Patient Enrollment, Amortization Installments & Contractual Edit-Lock
     */
    public function up(): void
    {
        // 1. Reusable Clinic Packages Catalog
        Schema::create('clinic_packages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('package_name', 150);
            $table->string('payment_type', 30)->default('Installment'); // 'Installment', 'Full Payment'
            $table->decimal('discount_percent', 5, 2)->default(0.00);
            $table->decimal('contract_amount', 12, 2)->default(0.00);
            $table->string('status', 20)->default('ACTIVE'); // 'ACTIVE', 'ARCHIVED'
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['tenant_id', 'package_name'], 'uniq_tenant_package_name');
            $table->index(['tenant_id', 'status'], 'idx_pkg_tenant_status');
        });

        // 2. Patient Enrolled Packages
        Schema::create('patient_packages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('package_id')->constrained('clinic_packages')->cascadeOnDelete();
            $table->decimal('contract_amount', 12, 2);
            $table->decimal('discount_percent', 5, 2)->default(0.00);
            $table->decimal('discount_amount', 12, 2)->default(0.00);
            $table->decimal('total_payable', 12, 2);
            $table->decimal('amount_paid', 12, 2)->default(0.00);
            $table->decimal('remaining_balance', 12, 2);
            $table->string('status', 20)->default('ACTIVE'); // 'ACTIVE', 'COMPLETED', 'CANCELLED'
            $table->foreignId('enrolled_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->timestamp('enrolled_at')->useCurrent();
            $table->timestamp('completed_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'patient_id'], 'idx_pat_pkg_tenant_patient');
            $table->index(['tenant_id', 'package_id'], 'idx_pat_pkg_tenant_package');
            $table->index(['tenant_id', 'status'], 'idx_pat_pkg_tenant_status');
        });

        // 3. Package Installment Payments
        Schema::create('package_payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('patient_package_id')->constrained('patient_packages')->cascadeOnDelete();
            $table->foreignId('visit_id')->nullable()->constrained('patient_visits')->nullOnDelete();
            $table->foreignId('invoice_id')->nullable()->constrained('invoices')->nullOnDelete();
            $table->foreignId('payment_transaction_id')->nullable()->constrained('payment_transactions')->nullOnDelete();
            $table->decimal('amount_paid', 12, 2);
            $table->date('payment_date');
            $table->string('remarks', 255)->default(''); // Month covered e.g. "January", or installment note
            $table->decimal('previous_balance', 12, 2);
            $table->decimal('new_balance', 12, 2);
            $table->string('payment_method', 30)->default('cash'); // cash, credit_card, debit_card, gcash, bank_transfer, other
            $table->string('status', 20)->default('completed'); // draft, completed, voided
            $table->foreignId('recorded_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('voided_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('void_reason', 255)->nullable();
            $table->timestamp('voided_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'patient_package_id'], 'idx_pkg_pay_tenant_package');
            $table->index(['tenant_id', 'status'], 'idx_pkg_pay_tenant_status');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('package_payments');
        Schema::dropIfExists('patient_packages');
        Schema::dropIfExists('clinic_packages');
    }
};

