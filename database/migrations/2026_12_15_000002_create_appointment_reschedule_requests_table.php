<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('appointment_reschedule_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('appointment_id')->constrained('appointments')->cascadeOnDelete();
            $table->foreignId('appointment_token_id')->nullable()->constrained('appointment_tokens')->nullOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();

            $table->date('original_day');
            $table->dateTime('original_start_at');
            $table->dateTime('original_end_at');
            $table->unsignedSmallInteger('original_duration_minutes');
            $table->string('original_status', 32);
            $table->unsignedInteger('expected_revision');

            $table->date('requested_day');
            $table->string('status', 24)->default('pending'); // pending, approved, rejected, cancelled, expired
            $table->string('patient_reason', 250)->nullable();
            $table->string('rejection_reason', 500)->nullable();
            $table->foreignId('reviewed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'branch_id', 'status'], 'idx_arr_tenant_branch_status');
            $table->index(['appointment_id', 'status'], 'idx_arr_appointment_status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appointment_reschedule_requests');
    }
};
