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
        Schema::table('notification_deliveries', function (Blueprint $table) {
            $table->string('claim_token', 64)->nullable()->after('status');
            $table->string('provider_message_id', 255)->nullable()
                ->after('claim_token')
                ->comment('External provider message reference ID. Recorded after successful handoff.');

            $table->index('claim_token', 'idx_delivery_claim_token');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('notification_deliveries', function (Blueprint $table) {
            $table->dropIndex('idx_delivery_claim_token');
            $table->dropColumn(['claim_token', 'provider_message_id']);
        });
    }
};
