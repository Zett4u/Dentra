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
        Schema::create('notification_deliveries', function (Blueprint $table) {
            $table->id(); // BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            
            // Relational links to logical reminder or in-app notification
            $table->foreignId('reminder_instance_id')->nullable()->constrained('reminder_instances')->nullOnDelete();
            $table->foreignId('notification_id')->nullable()->constrained('notifications')->nullOnDelete();

            $table->enum('channel', ['messenger', 'email', 'sms', 'push', 'webhook']);
            $table->string('recipient_reference', 255);
            $table->string('idempotency_key', 64);
            $table->enum('status', ['pending', 'processing', 'sent', 'failed_retryable', 'failed_terminal'])->default('pending');

            // Lease tracking for crash recovery and concurrency
            $table->dateTime('processing_started_at')->nullable();
            $table->dateTime('lease_expires_at')->nullable();
            $table->integer('attempt_count')->default(0);
            $table->text('last_error')->nullable();
            $table->timestamps();

            // Unique key for strict delivery idempotency
            $table->unique('idempotency_key', 'uq_delivery_idempotency');

            // Indexes
            $table->index(['status', 'lease_expires_at'], 'idx_delivery_claim');
            $table->index(['tenant_id', 'channel'], 'idx_tenant_channel');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('notification_deliveries');
    }
};
