<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('treatment_plan_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('doctor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('visit_id_completed')->nullable()->constrained('patient_visits')->nullOnDelete();
            $table->foreignId('linked_ledger_id')->nullable()->constrained('visit_treatment_ledgers')->nullOnDelete();
            $table->unsignedBigInteger('legacy_card_id')->nullable();
            $table->unsignedBigInteger('legacy_plan_item_id')->nullable();
            $table->date('planned_date')->nullable();
            $table->date('completed_date')->nullable();
            $table->string('procedure_name', 255);
            $table->text('finding')->nullable();
            $table->string('tooth_number', 30)->nullable();
            $table->string('raw_tooth_token', 30)->nullable();
            $table->decimal('fee', 10, 2)->default(0.00);
            $table->decimal('discount_percent', 5, 2)->default(0.00);
            $table->decimal('discount_amount', 10, 2)->default(0.00);
            $table->decimal('net_amount', 10, 2)->default(0.00);
            $table->decimal('paid_amount', 10, 2)->default(0.00);
            $table->decimal('balance', 10, 2)->default(0.00);
            $table->string('status', 30)->default('pending');
            $table->string('raw_legacy_status', 30)->nullable();
            $table->boolean('is_selected_for_visit')->default(false);
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'patient_id', 'status'], 'idx_tpi_tenant_patient_status');
            $table->index(['tenant_id', 'linked_ledger_id'], 'idx_tpi_tenant_ledger');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('treatment_plan_items');
    }
};
