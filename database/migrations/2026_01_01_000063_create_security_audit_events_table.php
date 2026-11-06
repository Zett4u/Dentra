<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('security_audit_events')) {
            Schema::create('security_audit_events', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('tenant_id')->nullable()->index();
                $table->unsignedBigInteger('branch_id')->nullable()->index();
                $table->string('actor_type', 40)->default('user');
                $table->unsignedBigInteger('actor_id')->nullable()->index();
                $table->string('action', 120)->index();
                $table->string('resource_type', 80)->nullable()->index();
                $table->string('resource_id', 80)->nullable()->index();
                $table->unsignedBigInteger('patient_id')->nullable()->index();
                $table->string('ip_address', 64)->nullable();
                $table->json('context')->nullable();
                $table->timestamp('occurred_at')->useCurrent()->index();
                $table->timestamps();

                $table->index(['tenant_id', 'occurred_at']);
                $table->index(['tenant_id', 'patient_id', 'occurred_at']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('security_audit_events');
    }
};

