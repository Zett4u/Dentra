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
        Schema::table('tenant_subscriptions', function (Blueprint $table) {
            if (! Schema::hasColumn('tenant_subscriptions', 'subscription_version')) {
                $table->unsignedBigInteger('subscription_version')->default(0)->after('last_synced_at');
                $table->index('subscription_version', 'idx_tenant_subscriptions_version');
            }
            if (! Schema::hasColumn('tenant_subscriptions', 'external_subscription_id')) {
                $table->string('external_subscription_id', 64)->nullable()->after('subscription_version');
                $table->index('external_subscription_id', 'idx_tenant_subscriptions_ext_id');
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('tenant_subscriptions', function (Blueprint $table) {
            if (Schema::hasColumn('tenant_subscriptions', 'external_subscription_id')) {
                $table->dropIndex('idx_tenant_subscriptions_ext_id');
                $table->dropColumn('external_subscription_id');
            }
            if (Schema::hasColumn('tenant_subscriptions', 'subscription_version')) {
                $table->dropIndex('idx_tenant_subscriptions_version');
                $table->dropColumn('subscription_version');
            }
        });
    }
};
