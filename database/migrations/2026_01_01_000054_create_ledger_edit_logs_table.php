<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * S1-09.3 Immutable Ledger Audit Log for Post-Completion Adjustments
     */
    public function up(): void
    {
        Schema::create('ledger_edit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('ledger_id')->nullable()->constrained('visit_treatment_ledgers')->nullOnDelete();
            $table->foreignId('visit_id')->constrained('patient_visits')->cascadeOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('doctor_id')->constrained('users')->cascadeOnDelete();
            $table->string('field_changed', 100);
            $table->longText('old_value')->nullable();
            $table->longText('new_value')->nullable();
            $table->string('edit_reason', 255);
            $table->foreignId('edited_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->timestamps();

            $table->index(['tenant_id', 'visit_id']);
            $table->index(['tenant_id', 'patient_id']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('ledger_edit_logs');
    }
};

