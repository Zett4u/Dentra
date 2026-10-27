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
        Schema::create('communication_consents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->unsignedBigInteger('patient_id');
            $table->enum('channel', ['email', 'sms', 'messenger', 'push']);
            $table->enum('status', ['granted', 'denied', 'withdrawn'])->default('granted');
            $table->string('contact_hmac', 64);
            $table->unsignedBigInteger('last_event_id')->nullable();
            $table->timestamps();

            $table->unique(['tenant_id', 'patient_id', 'channel'], 'uq_consent_current');
            $table->index(['tenant_id', 'channel', 'contact_hmac'], 'idx_consent_lookup');
        });

        Schema::create('communication_consent_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->unsignedBigInteger('patient_id');
            $table->enum('channel', ['email', 'sms', 'messenger', 'push']);
            $table->enum('event_type', ['granted', 'withdrawn', 'denied', 'provider_opt_out', 'staff_recorded', 'system']);
            $table->enum('source', ['patient_portal', 'staff_recorded', 'provider_opt_out', 'system', 'api']);
            $table->unsignedBigInteger('actor_user_id')->nullable();
            $table->string('contact_hmac', 64);
            $table->string('evidence_ref', 255)->nullable();
            $table->timestamp('occurred_at');
            $table->timestamp('created_at')->nullable();

            $table->index(['tenant_id', 'patient_id', 'channel'], 'idx_consent_events_patient');
            $table->index(['tenant_id', 'occurred_at'], 'idx_consent_events_occurred');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('communication_consent_events');
        Schema::dropIfExists('communication_consents');
    }
};
