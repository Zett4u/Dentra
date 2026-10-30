<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('appointments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');
            $table->foreignId('patient_id')->constrained('patients')->onDelete('restrict');
            $table->foreignId('dentist_user_id')->constrained('users')->onDelete('restrict');

            $table->enum('scheduling_type', ['fixed_one_hour', 'open_time'])->default('fixed_one_hour');
            $table->date('appointment_day');
            $table->dateTime('scheduled_start_at')->nullable();
            $table->dateTime('scheduled_end_at')->nullable();

            $table->enum('status', [
                'pending_confirmation',
                'confirmed',
                'checked_in',
                'seated',
                'completed',
                'cancelled',
                'no_show',
                'needs_reschedule',
            ])->default('confirmed');

            $table->text('notes')->nullable();
            $table->foreignId('booked_by_user_id')->nullable()->constrained('users')->onDelete('set null');

            $table->timestamp('cancelled_at')->nullable();
            $table->foreignId('cancelled_by_user_id')->nullable()->constrained('users')->onDelete('set null');
            $table->text('cancellation_reason')->nullable();

            $table->timestamps();
            $table->softDeletes();

            // High performance composite indexes
            $table->index(['tenant_id', 'branch_id', 'appointment_day'], 'idx_appt_tenant_branch_day');
            $table->index(['tenant_id', 'dentist_user_id', 'scheduled_start_at', 'scheduled_end_at', 'status'], 'idx_appt_dentist_range');
            $table->index(['tenant_id', 'patient_id', 'appointment_day'], 'idx_appt_patient_day');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('appointments');
    }
};
