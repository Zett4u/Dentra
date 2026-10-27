<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 3.2 patient_branch_assignments table.
     */
    public function up(): void
    {
        Schema::create('patient_branch_assignments', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->unsignedBigInteger('patient_id');
            $table->unsignedBigInteger('branch_id');
            $table->enum('assignment_type', ['primary', 'secondary'])->default('primary');

            // Generated column: 1 when primary, NULL when secondary.
            // Enforces at most one primary per patient while permitting unlimited secondary rows.
            $table->tinyInteger('primary_flag')->nullable()->storedAs("IF(assignment_type = 'primary', 1, NULL)");

            $table->dateTime('assigned_at');
            $table->unsignedBigInteger('assigned_by_user_id')->nullable();
            $table->text('notes')->nullable();

            // Uniqueness invariants
            $table->unique(['patient_id', 'branch_id'], 'uq_pba_patient_branch');
            $table->unique(['patient_id', 'primary_flag'], 'uq_pba_patient_one_primary');

            // Foreign keys
            $table->foreign('tenant_id', 'fk_pba_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict');

            $table->foreign('patient_id', 'fk_pba_patient')
                ->references('id')
                ->on('patients')
                ->onDelete('cascade');

            $table->foreign('branch_id', 'fk_pba_branch')
                ->references('id')
                ->on('branches')
                ->onDelete('restrict');

            $table->foreign('assigned_by_user_id', 'fk_pba_assigner')
                ->references('id')
                ->on('users')
                ->onDelete('set null');

            // Indexes
            $table->index(['tenant_id', 'patient_id'], 'idx_pba_tenant_patient');
            $table->index(['tenant_id', 'branch_id'], 'idx_pba_tenant_branch');
            $table->index(['branch_id', 'primary_flag'], 'idx_pba_branch_primary');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('patient_branch_assignments');
    }
};
