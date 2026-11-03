<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * S1-11.1: Formal Invoicing & Point-of-Sale (POS) Multi-Tender Payment Recording
     */
    public function up(): void
    {
        // 1. Tenant Invoice & Payment Atomic Sequence Tracking
        Schema::create('tenant_invoice_sequences', function (Blueprint $table) {
            $table->unsignedBigInteger('tenant_id');
            $table->string('sequence_type', 30); // 'invoice', 'payment'
            $table->string('date_key', 8);       // YYYYMMDD
            $table->unsignedBigInteger('next_value')->default(1);
            $table->timestamps();

            $table->primary(['tenant_id', 'sequence_type', 'date_key'], 'pk_tenant_seq_date');
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });

        // 2. Invoices (Formal BIR-Compliant Billing Ledger)
        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->string('invoice_number', 50);
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('doctor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('visit_id')->nullable()->constrained('patient_visits')->nullOnDelete();
            $table->foreignId('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->foreignId('queue_ticket_id')->nullable()->constrained('queue_tickets')->nullOnDelete();
            $table->string('invoice_status', 20)->default('draft'); // draft, finalized, void
            $table->string('payment_status', 20)->default('unpaid'); // unpaid, partial, paid
            $table->decimal('subtotal', 12, 2)->default(0.00);
            $table->decimal('discount_amount', 12, 2)->default(0.00);
            $table->decimal('tax_amount', 12, 2)->default(0.00);
            $table->decimal('total_amount', 12, 2)->default(0.00);
            $table->decimal('amount_paid', 12, 2)->default(0.00);
            $table->decimal('balance_due', 12, 2)->default(0.00);
            $table->text('notes')->nullable();
            $table->foreignId('created_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->timestamp('finalized_at')->nullable();
            $table->timestamp('voided_at')->nullable();
            $table->timestamps();

            $table->unique(['tenant_id', 'invoice_number'], 'uniq_tenant_invoice_num');
            $table->index(['tenant_id', 'patient_id'], 'idx_inv_tenant_patient');
            $table->index(['tenant_id', 'visit_id'], 'idx_inv_tenant_visit');
            $table->index(['tenant_id', 'invoice_status'], 'idx_inv_tenant_status');
        });

        // 3. Itemized Invoice Lines
        Schema::create('invoice_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('invoice_id')->constrained('invoices')->cascadeOnDelete();
            $table->string('source_type', 30)->default('service'); // service, package, custom
            $table->unsignedBigInteger('source_id')->nullable();
            $table->string('service_name_snapshot', 255);
            $table->string('tooth_number_snapshot', 30)->nullable();
            $table->decimal('unit_price_snapshot', 12, 2)->default(0.00);
            $table->integer('quantity')->default(1);
            $table->decimal('discount_amount', 12, 2)->default(0.00);
            $table->decimal('line_total', 12, 2)->default(0.00);
            $table->timestamps();

            $table->index(['tenant_id', 'invoice_id'], 'idx_item_tenant_invoice');
        });

        // 4. Payment Transactions (Multi-Tender POS Settlement)
        Schema::create('payment_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('invoice_id')->constrained('invoices')->cascadeOnDelete();
            $table->string('payment_number', 50);
            $table->string('action', 30)->default('payment'); // payment, refund, reversal
            $table->decimal('amount', 12, 2);
            $table->string('payment_method', 30)->default('cash'); // cash, card, gcash, bank_transfer, other
            $table->string('reference_number', 100)->nullable();
            $table->string('previous_payment_status', 20)->default('unpaid');
            $table->string('new_payment_status', 20)->default('paid');
            $table->foreignId('recorded_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->string('reason', 255)->nullable();
            $table->text('notes')->nullable();
            $table->timestamp('recorded_at')->useCurrent();
            $table->timestamps();

            $table->unique(['tenant_id', 'payment_number'], 'uniq_tenant_payment_num');
            $table->index(['tenant_id', 'invoice_id'], 'idx_pay_tenant_invoice');
            $table->index(['tenant_id', 'recorded_by_user_id'], 'idx_pay_tenant_user');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('payment_transactions');
        Schema::dropIfExists('invoice_items');
        Schema::dropIfExists('invoices');
        Schema::dropIfExists('tenant_invoice_sequences');
    }
};

