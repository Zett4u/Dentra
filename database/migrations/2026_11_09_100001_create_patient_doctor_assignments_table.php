<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_doctor_assignments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('doctor_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('assigned_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->enum('transfer_type', ['direct_assignment', 'direct_transfer', 'system', 'release'])
                ->default('direct_assignment');
            $table->text('transfer_reason')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamp('assigned_at')->nullable()->useCurrent();
            $table->foreignId('closed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('closed_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'patient_id', 'is_active'], 'idx_pda_tenant_patient_active');
            $table->index(['tenant_id', 'doctor_id', 'is_active'], 'idx_pda_tenant_doctor_active');
            $table->index(['tenant_id', 'branch_id', 'is_active'], 'idx_pda_tenant_branch_active');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patient_doctor_assignments');
    }
};
