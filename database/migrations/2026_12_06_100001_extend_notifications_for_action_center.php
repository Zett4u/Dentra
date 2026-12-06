<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            if (! Schema::hasColumn('notifications', 'branch_id')) {
                $table->foreignId('branch_id')->nullable()->after('tenant_id')->constrained('branches')->nullOnDelete();
            }
            if (! Schema::hasColumn('notifications', 'action_item_id')) {
                $table->unsignedBigInteger('action_item_id')->nullable()->after('reference_id');
            }
            if (! Schema::hasColumn('notifications', 'category')) {
                $table->string('category', 40)->default('general')->after('type');
            }
            if (! Schema::hasColumn('notifications', 'priority')) {
                $table->string('priority', 20)->default('normal')->after('category');
            }
            if (! Schema::hasColumn('notifications', 'dedup_key')) {
                $table->string('dedup_key', 64)->nullable()->after('priority');
            }
            if (! Schema::hasColumn('notifications', 'expires_at')) {
                $table->dateTime('expires_at')->nullable()->after('read_at');
            }
            if (! Schema::hasColumn('notifications', 'archived_at')) {
                $table->dateTime('archived_at')->nullable()->after('expires_at');
            }

            if (! Schema::hasIndex('notifications', 'idx_notif_branch_unread')) {
                $table->index(['tenant_id', 'user_id', 'branch_id', 'archived_at', 'read_at', 'id'], 'idx_notif_branch_unread');
            }
            if (! Schema::hasIndex('notifications', 'idx_notif_branch_cat')) {
                $table->index(['tenant_id', 'user_id', 'branch_id', 'category', 'id'], 'idx_notif_branch_cat');
            }
            if (! Schema::hasIndex('notifications', 'idx_notif_action_item')) {
                $table->index(['tenant_id', 'action_item_id'], 'idx_notif_action_item');
            }
            if (! Schema::hasIndex('notifications', 'uq_notif_recipient_dedup')) {
                $table->unique(['tenant_id', 'user_id', 'dedup_key'], 'uq_notif_recipient_dedup');
            }
        });
    }

    public function down(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            if (Schema::hasIndex('notifications', 'uq_notif_recipient_dedup')) {
                $table->dropUnique('uq_notif_recipient_dedup');
            }
            if (Schema::hasIndex('notifications', 'idx_notif_action_item')) {
                $table->dropIndex('idx_notif_action_item');
            }
            if (Schema::hasIndex('notifications', 'idx_notif_branch_cat')) {
                $table->dropIndex('idx_notif_branch_cat');
            }
            if (Schema::hasIndex('notifications', 'idx_notif_branch_unread')) {
                $table->dropIndex('idx_notif_branch_unread');
            }

            if (Schema::hasColumn('notifications', 'branch_id')) {
                $table->dropForeign(['branch_id']);
                $table->dropColumn('branch_id');
            }
            foreach (['action_item_id', 'category', 'priority', 'dedup_key', 'expires_at', 'archived_at'] as $col) {
                if (Schema::hasColumn('notifications', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
