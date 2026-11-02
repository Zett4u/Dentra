<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-09.1: Clinical Notes & Note Amendments schema.
     * Implements SOAP clinical documentation linked to patient visits and patient identity.
     */
    public function up(): void
    {
        Schema::dropIfExists('clinical_note_amendments');
        Schema::dropIfExists('clinical_notes');

        Schema::create('clinical_notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');
            $table->foreignId('visit_id')->constrained('patient_visits')->onDelete('cascade');
            $table->foreignId('patient_id')->constrained('patients')->onDelete('restrict');
            $table->foreignId('doctor_id')->constrained('users')->onDelete('restrict');

            // Structured SOAP fields
            $table->longText('subjective')->nullable();
            $table->longText('objective')->nullable();
            $table->longText('assessment')->nullable();
            $table->longText('plan')->nullable();

            // Status and locking
            $table->boolean('is_locked')->default(false);
            $table->timestamp('locked_at')->nullable();
            $table->foreignId('locked_by')->nullable()->constrained('users')->onDelete('set null');

            // Optimistic concurrency control version
            $table->unsignedInteger('version')->default(1);

            $table->timestamps();
            $table->softDeletes();

            $table->unique(['tenant_id', 'visit_id'], 'uq_clinical_notes_visit');
            $table->index(['tenant_id', 'patient_id', 'created_at'], 'idx_clinical_notes_patient');
            $table->index(['tenant_id', 'doctor_id', 'created_at'], 'idx_clinical_notes_doctor');
        });

        Schema::create('clinical_note_amendments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('clinical_note_id')->constrained('clinical_notes')->onDelete('cascade');
            $table->foreignId('doctor_id')->constrained('users')->onDelete('restrict');

            $table->text('amendment_text');
            $table->string('reason', 255);
            $table->timestamp('signed_at')->useCurrent();

            $table->timestamps();

            $table->index(['tenant_id', 'clinical_note_id'], 'idx_amendments_note');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('clinical_note_amendments');
        Schema::dropIfExists('clinical_notes');
    }
};

