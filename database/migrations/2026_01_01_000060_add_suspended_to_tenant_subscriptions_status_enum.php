<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // Add 'suspended' to status enum on tenant_subscriptions
        DB::statement("ALTER TABLE tenant_subscriptions MODIFY COLUMN status ENUM('trial', 'active', 'expiring', 'grace_period', 'expired', 'suspended', 'cancelled') NOT NULL DEFAULT 'trial'");
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        // Revert to original enum without 'suspended'
        DB::statement("ALTER TABLE tenant_subscriptions MODIFY COLUMN status ENUM('trial', 'active', 'expiring', 'grace_period', 'expired', 'cancelled') NOT NULL DEFAULT 'trial'");
    }
};

