<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('push_subscriptions', function (Blueprint $table): void {
            if (! Schema::hasColumn('push_subscriptions', 'branch_id')) {
                $table->foreignId('branch_id')->nullable()->after('user_id')->constrained('branches')->nullOnDelete();
            }
            if (! Schema::hasColumn('push_subscriptions', 'user_agent')) {
                $table->string('user_agent', 255)->nullable()->after('device_name');
            }
            if (! Schema::hasColumn('push_subscriptions', 'content_encoding')) {
                $table->string('content_encoding', 32)->default('aes128gcm')->after('auth_token');
            }
            if (! Schema::hasColumn('push_subscriptions', 'last_success_at')) {
                $table->dateTime('last_success_at')->nullable()->after('last_seen_at');
            }
            if (! Schema::hasColumn('push_subscriptions', 'last_failure_at')) {
                $table->dateTime('last_failure_at')->nullable()->after('last_success_at');
            }
            if (! Schema::hasColumn('push_subscriptions', 'last_error')) {
                $table->string('last_error', 500)->nullable()->after('last_failure_at');
            }
            if (! Schema::hasColumn('push_subscriptions', 'consecutive_failures')) {
                $table->unsignedTinyInteger('consecutive_failures')->default(0)->after('last_error');
            }
            if (! Schema::hasColumn('push_subscriptions', 'revoked_at')) {
                $table->dateTime('revoked_at')->nullable()->after('consecutive_failures');
            }

            // Expand key columns so Laravel encrypted payloads never truncate
            $table->text('public_key')->change();
            $table->text('auth_token')->change();

            $table->index(['tenant_id', 'branch_id', 'status'], 'idx_push_sub_tenant_branch_status');
            $table->index(['status', 'last_seen_at'], 'idx_push_sub_status_seen');
        });

        Schema::table('notification_deliveries', function (Blueprint $table): void {
            if (! Schema::hasColumn('notification_deliveries', 'push_subscription_id')) {
                $table->foreignId('push_subscription_id')->nullable()->after('notification_id')->constrained('push_subscriptions')->nullOnDelete();
                $table->index(['push_subscription_id', 'status'], 'idx_delivery_push_sub_status');
            }
        });

        if (Schema::hasTable('user_notification_preferences') && ! Schema::hasColumn('user_notification_preferences', 'push_enabled')) {
            Schema::table('user_notification_preferences', function (Blueprint $table): void {
                $table->boolean('push_enabled')->default(true)->after('sound_mode');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('user_notification_preferences') && Schema::hasColumn('user_notification_preferences', 'push_enabled')) {
            Schema::table('user_notification_preferences', function (Blueprint $table): void {
                $table->dropColumn('push_enabled');
            });
        }

        if (Schema::hasColumn('notification_deliveries', 'push_subscription_id')) {
            Schema::table('notification_deliveries', function (Blueprint $table): void {
                $table->dropIndex('idx_delivery_push_sub_status');
                $table->dropConstrainedForeignId('push_subscription_id');
            });
        }

        Schema::table('push_subscriptions', function (Blueprint $table): void {
            $table->dropIndex('idx_push_sub_tenant_branch_status');
            $table->dropIndex('idx_push_sub_status_seen');

            if (Schema::hasColumn('push_subscriptions', 'branch_id')) {
                $table->dropConstrainedForeignId('branch_id');
            }

            foreach (['user_agent', 'content_encoding', 'last_success_at', 'last_failure_at', 'last_error', 'consecutive_failures', 'revoked_at'] as $column) {
                if (Schema::hasColumn('push_subscriptions', $column)) {
                    $table->dropColumn($column);
                }
            }

            $table->string('public_key', 255)->change();
            $table->string('auth_token', 255)->change();
        });
    }
};
