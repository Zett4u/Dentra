<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 3.6 patient_portal_delegations table.
     */
    public function up(): void
    {
        Schema::create('patient_portal_delegations', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->unsignedBigInteger('guardian_user_id')->comment('The portal user granted delegated access');
            $table->unsignedBigInteger('dependent_patient_id')->comment('The patient record being accessed');
            $table->addColumn('set', 'scope', [
                'allowed' => ['read_profile', 'read_appointments', 'read_billing'],
            ])->comment('Authorized access scope');
            $table->enum('status', ['active', 'revoked', 'expired'])->default('active');
            $table->dateTime('granted_at');
            $table->unsignedBigInteger('granted_by_user_id')->comment('Staff/admin who authorized the delegation');
            $table->dateTime('expires_at')->nullable();
            $table->dateTime('revoked_at')->nullable();
            $table->unsignedBigInteger('revoked_by_user_id')->nullable();

            // Unique key
            $table->unique(['guardian_user_id', 'dependent_patient_id', 'tenant_id'], 'uq_ppd_guardian_dependent');

            // Foreign keys
            $table->foreign('tenant_id', 'fk_ppd_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict');

            $table->foreign('guardian_user_id', 'fk_ppd_guardian')
                ->references('id')
                ->on('users')
                ->onDelete('cascade');

            $table->foreign('dependent_patient_id', 'fk_ppd_dependent')
                ->references('id')
                ->on('patients')
                ->onDelete('cascade');

            $table->foreign('granted_by_user_id', 'fk_ppd_granter')
                ->references('id')
                ->on('users')
                ->onDelete('restrict');

            $table->foreign('revoked_by_user_id', 'fk_ppd_revoker')
                ->references('id')
                ->on('users')
                ->onDelete('set null');

            // Indexes
            $table->index(['guardian_user_id', 'status'], 'idx_ppd_guardian_status');
            $table->index(['dependent_patient_id', 'status'], 'idx_ppd_dependent_status');
            $table->index('tenant_id', 'idx_ppd_tenant');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('patient_portal_delegations');
    }
};
