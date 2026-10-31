<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * S1-07.2: Create walk_in_intakes table for authorized front-desk walk-in intake.
 * Records physical patient arrival at reception without prematurely falsifying
 * dentist hourly calendar time slots or unapproved live queue triage states.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('walk_in_intakes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');
            $table->foreignId('patient_id')->constrained('patients')->onDelete('restrict');
            $table->foreignId('appointment_id')->nullable()->constrained('appointments')->onDelete('set null');
            $table->foreignId('preferred_dentist_user_id')->nullable()->constrained('users')->onDelete('restrict');

            $table->date('arrival_day');
            $table->dateTime('arrived_at');

            $table->enum('intake_status', [
                'pending_intake',
                'queued',
                'completed',
                'cancelled',
            ])->default('pending_intake');

            $table->enum('source', [
                'reception_walk_in',
                'emergency_intake',
            ])->default('reception_walk_in');

            $table->text('notes')->nullable();
            $table->foreignId('recorded_by_user_id')->nullable()->constrained('users')->onDelete('set null');
            $table->string('idempotency_key', 64)->nullable();

            $table->timestamps();
            $table->softDeletes();

            // High performance composite indexes
            $table->index(['tenant_id', 'branch_id', 'arrival_day'], 'idx_walkin_tenant_branch_day');
            $table->index(['tenant_id', 'patient_id', 'arrival_day'], 'idx_walkin_tenant_patient_day');
            $table->index(['tenant_id', 'idempotency_key'], 'idx_walkin_tenant_idempotency');
            $table->index(['tenant_id', 'branch_id', 'intake_status'], 'idx_walkin_tenant_branch_status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('walk_in_intakes');
    }
};
