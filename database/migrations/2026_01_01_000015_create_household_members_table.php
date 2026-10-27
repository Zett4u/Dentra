<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 3.4 household_members table.
     */
    public function up(): void
    {
        Schema::create('household_members', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('household_id');
            $table->unsignedBigInteger('patient_id');
            $table->unsignedBigInteger('tenant_id');
            $table->enum('relationship_type', [
                'self',
                'spouse_partner',
                'child',
                'parent',
                'sibling',
                'guardian',
                'dependent',
                'grandparent',
                'grandchild',
                'other',
            ])->default('other');
            $table->dateTime('joined_at');
            $table->unsignedBigInteger('added_by_user_id')->nullable();

            // Uniqueness invariants
            $table->unique(['household_id', 'patient_id'], 'uq_hm_household_patient');

            // Foreign keys
            $table->foreign('household_id', 'fk_hm_household')
                ->references('id')
                ->on('households')
                ->onDelete('cascade');

            $table->foreign('patient_id', 'fk_hm_patient')
                ->references('id')
                ->on('patients')
                ->onDelete('cascade');

            $table->foreign('tenant_id', 'fk_hm_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict');

            $table->foreign('added_by_user_id', 'fk_hm_adder')
                ->references('id')
                ->on('users')
                ->onDelete('set null');

            // Indexes
            $table->index(['tenant_id', 'patient_id'], 'idx_hm_tenant_patient');
            $table->index(['tenant_id', 'household_id'], 'idx_hm_tenant_household');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('household_members');
    }
};
