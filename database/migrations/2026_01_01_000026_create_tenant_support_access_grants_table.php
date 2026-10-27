<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 4 Section 13: Explicit Super Admin / Support Access Boundary.
     */
    public function up(): void
    {
        Schema::create('tenant_support_access_grants', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('restrict');
            $table->foreignId('support_user_id')->constrained('users')->onDelete('cascade');
            $table->foreignId('granted_by_user_id')->constrained('users')->onDelete('restrict');
            $table->string('reason', 255)->comment('Explicit justification for support access');
            $table->enum('status', ['active', 'expired', 'revoked'])->default('active');
            $table->dateTime('granted_at');
            $table->dateTime('expires_at')->comment('Time-bounded expiration');
            $table->dateTime('revoked_at')->nullable();
            $table->foreignId('revoked_by_user_id')->nullable()->constrained('users')->onDelete('set null');
            $table->timestamps();

            $table->index(['tenant_id', 'support_user_id', 'status'], 'idx_tsa_tenant_user_status');
            $table->index('expires_at', 'idx_tsa_expires_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('tenant_support_access_grants');
    }
};
