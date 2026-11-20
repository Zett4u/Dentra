<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_availability_invitations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('invited_by_user_id')->nullable()->constrained('users')->nullOnDelete();

            // Secure 64-character SHA-256 token hash (never store raw token)
            $table->string('token_hash', 64)->unique('idx_pai_token_hash');
            $table->timestamp('expires_at');

            $table->enum('status', ['pending', 'submitted', 'reviewed', 'expired', 'cancelled'])
                ->default('pending');

            // Today's immediate availability choices
            $table->boolean('today_morning')->default(false);
            $table->boolean('today_afternoon')->default(false);
            $table->boolean('today_evening')->default(false);

            // Future date availability preferences JSON array:
            // [{"date": "2026-11-25", "time_of_day": "morning"|"afternoon"|"evening"|"any"}]
            $table->json('preferred_dates')->nullable();

            $table->text('patient_notes')->nullable();
            $table->timestamp('submitted_at')->nullable();

            $table->foreignId('reviewed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();

            $table->timestamp('used_at')->nullable();
            $table->timestamp('revoked_at')->nullable();

            $table->timestamps();

            $table->index(['tenant_id', 'branch_id', 'status'], 'idx_pai_tenant_branch_status');
            $table->index(['tenant_id', 'patient_id', 'status'], 'idx_pai_tenant_patient_status');
            $table->index(['expires_at'], 'idx_pai_expires_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patient_availability_invitations');
    }
};
