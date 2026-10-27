<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 4: Section 17 Durable MySQL Webhook Idempotency.
     */
    public function up(): void
    {
        Schema::create('processed_webhook_events', function (Blueprint $table) {
            $table->id();
            $table->string('webhook_id', 128)->unique('uq_pwe_webhook_id');
            $table->string('source', 64)->default('xoftware_x');
            $table->string('event_type', 128);
            $table->unsignedBigInteger('tenant_id')->nullable();
            $table->char('payload_hash', 64)->comment('SHA-256 hash of payload');
            $table->enum('status', ['received', 'processing', 'processed', 'failed'])->default('received');
            $table->timestamp('processed_at')->nullable();
            $table->text('error_message')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'event_type'], 'idx_pwe_tenant_event');
            $table->index('created_at', 'idx_pwe_created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('processed_webhook_events');
    }
};
