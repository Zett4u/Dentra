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
        Schema::create('sse_events', function (Blueprint $table) {
            $table->id(); // BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY - Canonical global cursor
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('event_type', 100);
            $table->json('payload');
            $table->dateTime('created_at', 3);

            // Lease and Concurrency State
            $table->dateTime('claimed_at', 3)->nullable();
            $table->string('claim_token', 64)->nullable();
            $table->dateTime('claim_expires_at', 3)->nullable();

            // Resolution State
            $table->dateTime('published_at', 3)->nullable();
            $table->integer('publish_attempts')->default(0);
            $table->text('last_publish_error')->nullable();

            // Indexes
            $table->index(['published_at', 'claim_expires_at'], 'idx_sse_relay');
            $table->index(['tenant_id', 'id'], 'idx_sse_tenant_cursor');
            $table->index('claim_token', 'idx_sse_claim_token');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('sse_events');
    }
};
