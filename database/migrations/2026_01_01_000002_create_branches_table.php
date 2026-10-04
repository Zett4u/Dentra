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
        Schema::create('branches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('restrict');
            $table->string('name', 255);
            $table->string('slug', 100);
            $table->enum('status', ['active', 'inactive', 'closed'])->default('active');
            $table->text('address')->nullable();
            $table->string('phone', 50)->nullable();
            $table->timestamps();

            $table->unique(['tenant_id', 'slug'], 'uq_tenant_branch_slug');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('branches');
    }
};
