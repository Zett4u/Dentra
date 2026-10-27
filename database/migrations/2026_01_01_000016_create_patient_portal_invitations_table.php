<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 3.5 patient_portal_invitations table.
     */
    public function up(): void
    {
        Schema::create('patient_portal_invitations', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->unsignedBigInteger('patient_id');
            $table->string('token_hash', 64)->comment('SHA-256 hash of the raw one-time token');
            $table->unsignedBigInteger('invited_by_user_id')->nullable();
            $table->enum('status', ['pending', 'claimed', 'expired', 'revoked'])->default('pending');
            $table->dateTime('expires_at');
            $table->dateTime('claimed_at')->nullable();
            $table->unsignedBigInteger('claimed_by_user_id')->nullable();
            $table->dateTime('created_at');
            $table->dateTime('updated_at');

            // Unique key
            $table->unique('token_hash', 'uq_ppi_token_hash');

            // Foreign keys
            $table->foreign('tenant_id', 'fk_ppi_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict');

            $table->foreign('patient_id', 'fk_ppi_patient')
                ->references('id')
                ->on('patients')
                ->onDelete('cascade');

            $table->foreign('invited_by_user_id', 'fk_ppi_inviter')
                ->references('id')
                ->on('users')
                ->onDelete('set null');

            $table->foreign('claimed_by_user_id', 'fk_ppi_claimer')
                ->references('id')
                ->on('users')
                ->onDelete('set null');

            // Indexes
            $table->index(['patient_id', 'status'], 'idx_ppi_patient_status');
            $table->index('expires_at', 'idx_ppi_expires_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('patient_portal_invitations');
    }
};
