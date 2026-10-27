<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 4.2 / Section 14 Item 19 (Option A: Global per-tenant sequence).
     */
    public function up(): void
    {
        Schema::create('tenant_chart_sequences', function (Blueprint $table) {
            $table->unsignedBigInteger('tenant_id');
            $table->string('prefix', 20)->default('');
            $table->unsignedBigInteger('next_value')->default(1);

            $table->primary('tenant_id');
            $table->foreign('tenant_id', 'fk_tcs_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict')
                ->onUpdate('restrict');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('tenant_chart_sequences');
    }
};
