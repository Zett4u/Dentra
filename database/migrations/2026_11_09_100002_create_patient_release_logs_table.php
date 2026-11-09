<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_release_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('from_doctor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('released_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('released_by_role', 40)->nullable();
            $table->text('reason');
            $table->timestamp('released_at')->useCurrent();
            $table->timestamps();

            $table->index(['tenant_id', 'patient_id'], 'idx_prl_tenant_patient');
            $table->index(['tenant_id', 'from_doctor_id', 'released_at'], 'idx_prl_tenant_doctor_date');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patient_release_logs');
    }
};
