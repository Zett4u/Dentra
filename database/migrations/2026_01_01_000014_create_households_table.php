<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 3.3 households table.
     */
    public function up(): void
    {
        Schema::create('households', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->string('name', 255);
            $table->unsignedBigInteger('primary_contact_patient_id')->nullable();
            $table->unsignedBigInteger('billing_guarantor_patient_id')->nullable()->comment('Identity reference only. Billing logic lives in Gate 6.');
            $table->dateTime('created_at');
            $table->dateTime('updated_at');

            // Foreign keys
            $table->foreign('tenant_id', 'fk_household_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict');

            $table->foreign('primary_contact_patient_id', 'fk_household_contact')
                ->references('id')
                ->on('patients')
                ->onDelete('set null');

            $table->foreign('billing_guarantor_patient_id', 'fk_household_guarantor')
                ->references('id')
                ->on('patients')
                ->onDelete('set null');

            // Index
            $table->index('tenant_id', 'idx_households_tenant');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('households');
    }
};
