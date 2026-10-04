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
        Schema::create('tenant_memberships', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('restrict');
            $table->foreignId('user_id')->constrained('users')->onDelete('cascade');
            $table->enum('role', ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff', 'patient']);
            $table->enum('status', ['active', 'inactive', 'suspended', 'on_leave'])->default('active');
            $table->timestamp('joined_at');
            $table->timestamps();

            $table->unique(['tenant_id', 'user_id'], 'uq_tenant_user');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('tenant_memberships');
    }
};
