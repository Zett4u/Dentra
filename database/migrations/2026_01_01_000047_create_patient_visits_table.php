<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08.2: Patient visits / clinical encounter handoff model matching Legacy V1 patient_visits.
     * Records the treating doctor, scheduled doctor, patient, appointment, and queue ticket
     * without fabricating treatment or chart data.
     */
    public function up(): void
    {
        Schema::create('patient_visits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');

            $table->foreignId('patient_id')->constrained('patients')->onDelete('restrict');

            // Original scheduled doctor (from appointment or queue ticket)
            $table->foreignId('doctor_id')->constrained('users')->onDelete('restrict');

            // Actual treating doctor who called the patient and conducts the encounter
            $table->foreignId('treating_doctor_id')->constrained('users')->onDelete('restrict');

            $table->foreignId('appointment_id')->nullable()->constrained('appointments')->onDelete('set null');
            $table->foreignId('queue_ticket_id')->nullable()->constrained('queue_tickets')->onDelete('set null');

            $table->enum('status', [
                'open',
                'completed',
                'interrupted',
                'cancelled',
            ])->default('open');

            $table->enum('visit_type', [
                'consultation',
                'walk_in',
                'open_time',
                'emergency',
            ])->default('consultation');

            $table->dateTime('started_at');
            $table->dateTime('completed_at')->nullable();
            $table->text('chief_complaint')->nullable();
            $table->text('notes')->nullable();

            $table->timestamps();
            $table->softDeletes();

            $table->index(['tenant_id', 'branch_id', 'status'], 'idx_visits_scope_status');
            $table->index(['tenant_id', 'branch_id', 'doctor_id', 'status'], 'idx_visits_doc_status');
            $table->index(['tenant_id', 'branch_id', 'treating_doctor_id', 'status'], 'idx_visits_treating_doc_status');
            $table->index(['tenant_id', 'patient_id', 'status'], 'idx_visits_patient_status');
            $table->index(['tenant_id', 'queue_ticket_id'], 'idx_visits_queue_ticket');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patient_visits');
    }
};

