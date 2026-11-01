<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08: Additive queue persistence model representing Legacy V1 queue_tickets behavior.
     * Preserves scheduled_dentist_user_id vs dentist_user_id distinctions,
     * links to appointments and walk_in_intakes, and enforces multi-tenant integrity.
     */
    public function up(): void
    {
        Schema::create('queue_tickets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');

            // Dentist assigned to handle the ticket (can be changed on claim / alternate dentist assignment)
            $table->foreignId('dentist_user_id')->nullable()->constrained('users')->onDelete('restrict');

            // Dentist originally scheduled (immutable historical record preserved on takeover)
            $table->foreignId('scheduled_dentist_user_id')->nullable()->constrained('users')->onDelete('restrict');

            $table->foreignId('patient_id')->constrained('patients')->onDelete('restrict');
            $table->foreignId('appointment_id')->nullable()->constrained('appointments')->onDelete('set null');
            $table->foreignId('walk_in_intake_id')->nullable()->constrained('walk_in_intakes')->onDelete('set null');

            $table->date('queue_date');
            $table->unsignedInteger('queue_number');
            $table->string('queue_code', 32);

            $table->enum('status', [
                'pending',
                'waiting',
                'current',
                'done',
                'cancelled',
            ])->default('waiting');

            $table->enum('queue_type', [
                'fixed_one_hour',
                'open_time',
                'walk_in',
            ])->default('walk_in');

            $table->dateTime('scheduled_start_at')->nullable();
            $table->dateTime('scheduled_end_at')->nullable();
            $table->boolean('is_walk_in')->default(false);

            $table->foreignId('checked_in_by_user_id')->constrained('users')->onDelete('restrict');
            $table->dateTime('check_in_time');
            $table->dateTime('started_at')->nullable();
            $table->dateTime('completed_time')->nullable();

            $table->dateTime('cancelled_at')->nullable();
            $table->foreignId('cancelled_by_user_id')->nullable()->constrained('users')->onDelete('set null');
            $table->text('cancellation_reason')->nullable();

            $table->string('idempotency_key', 64)->nullable();
            $table->unsignedInteger('revision')->default(1);
            $table->text('notes')->nullable();

            $table->timestamps();
            $table->softDeletes();

            $table->unique(['tenant_id', 'branch_id', 'queue_code'], 'uq_queue_tenant_branch_code');
            $table->index(['tenant_id', 'branch_id', 'queue_date', 'status'], 'idx_queue_scope_day_status');
            $table->index(['tenant_id', 'branch_id', 'dentist_user_id', 'queue_date', 'status'], 'idx_queue_dentist_day_status');
            $table->index(['tenant_id', 'patient_id', 'queue_date', 'status'], 'idx_queue_patient_day_status');
            $table->index(['tenant_id', 'appointment_id'], 'idx_queue_appointment');
            $table->index(['tenant_id', 'walk_in_intake_id'], 'idx_queue_walk_in_intake');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('queue_tickets');
    }
};
