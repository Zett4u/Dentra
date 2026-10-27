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
        Schema::create('reminder_instances', function (Blueprint $table) {
            $table->id(); // BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            
            // Prepared identity for Gate 3 Appointments (No foreign key constraint yet)
            $table->unsignedBigInteger('appointment_id');
            $table->unsignedInteger('appointment_version')->default(1);
            $table->string('rule_id', 100);

            $table->dateTime('scheduled_for');
            $table->enum('status', ['scheduled', 'executing', 'completed', 'cancelled', 'invalidated'])->default('scheduled');
            $table->json('metadata')->nullable();
            $table->timestamps();

            // Unique Invariant: Prevent duplicate reminder instances for the same appointment version & rule
            $table->unique(['appointment_id', 'appointment_version', 'rule_id'], 'uq_appointment_version_rule');

            // Indexes
            $table->index(['tenant_id', 'status'], 'idx_tenant_status');
            $table->index(['status', 'scheduled_for'], 'idx_due_reminders');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('reminder_instances');
    }
};
