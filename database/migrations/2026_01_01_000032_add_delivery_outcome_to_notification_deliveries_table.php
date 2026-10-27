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
            $table->enum('delivery_outcome', [
                'delivered',
                'bounced',
                'complained',
                'unsubscribed',
                'uncertain',
                'confirmed_failed',
                'unknown',
            ])->nullable()->default(null)->after('provider_message_id');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('notification_deliveries', function (Blueprint $table) {
            $table->dropColumn('delivery_outcome');
        });
    }
};
