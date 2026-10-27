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
        Schema::create('tenant_message_quotas', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->enum('channel', ['email', 'sms', 'messenger', 'push']);
            $table->date('period_start');
            $table->unsignedInteger('quota_limit');
            $table->unsignedInteger('attempt_count')->default(0);
            $table->unsignedInteger('successful_submission_count')->default(0);
            $table->unsignedInteger('provider_billable_count')->default(0);
            $table->unsignedInteger('delivery_confirmed_count')->default(0);
            $table->timestamps();

            $table->unique(['tenant_id', 'channel', 'period_start'], 'uq_quota_period');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('tenant_message_quotas');
    }
};
