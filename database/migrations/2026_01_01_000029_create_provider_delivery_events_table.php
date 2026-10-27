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
        Schema::create('provider_delivery_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->enum('channel', ['email', 'sms', 'messenger', 'push']);
            $table->string('driver', 64);
            $table->string('provider_account_id', 128);
            $table->string('provider_message_id', 255);
            $table->string('event_type', 64);
            $table->char('raw_payload_hash', 64);
            $table->timestamp('processed_at')->nullable();
            $table->timestamp('created_at')->nullable();

            $table->unique(['provider_account_id', 'provider_message_id', 'event_type'], 'uq_provider_event');
            $table->index(['provider_account_id', 'provider_message_id'], 'idx_provider_msg');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('provider_delivery_events');
    }
};
