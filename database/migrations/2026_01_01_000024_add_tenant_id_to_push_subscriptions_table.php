<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('push_subscriptions', function (Blueprint $table) {
            $table->foreignId('tenant_id')->after('id')->constrained('tenants')->cascadeOnDelete();
            $table->index('user_id', 'idx_push_sub_user_id');
            $table->dropIndex('idx_user_status');
            $table->index(['tenant_id', 'user_id', 'status'], 'idx_tenant_user_status');
        });

        DB::statement('CREATE UNIQUE INDEX uq_tenant_user_endpoint ON push_subscriptions (tenant_id, user_id, endpoint(255))');
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::statement('DROP INDEX uq_tenant_user_endpoint ON push_subscriptions');

        Schema::table('push_subscriptions', function (Blueprint $table) {
            $table->index(['user_id', 'status'], 'idx_user_status');
            $table->dropIndex('idx_push_sub_user_id');
            $table->dropForeign(['tenant_id']);
            $table->dropIndex('idx_tenant_user_status');
            $table->dropColumn('tenant_id');
        });
    }
};
