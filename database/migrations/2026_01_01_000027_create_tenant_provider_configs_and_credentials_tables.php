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
        Schema::create('tenant_provider_configs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->enum('channel', ['email', 'sms', 'messenger', 'push']);
            $table->string('driver', 64);
            $table->enum('mode', ['platform_default', 'byo'])->default('platform_default');
            $table->unsignedTinyInteger('priority')->default(1);
            $table->string('provider_account_id', 255);
            $table->string('sender_identity', 255)->nullable();
            $table->enum('status', ['active', 'retiring', 'revoked'])->default('active');
            $table->timestamps();

            $table->unique(['tenant_id', 'channel', 'priority'], 'uq_tenant_channel_priority');
            $table->index(['tenant_id', 'channel'], 'idx_tpc_tenant_channel');
            $table->index('provider_account_id', 'idx_tpc_provider_account');
        });

        Schema::create('tenant_provider_credentials', function (Blueprint $table) {
            $table->id();
            $table->foreignId('provider_config_id')->constrained('tenant_provider_configs')->cascadeOnDelete();
            $table->unsignedSmallInteger('credential_version')->default(1);
            $table->string('encryption_algorithm', 32)->default('AES-256-GCM');
            $table->string('key_purpose', 64)->default('provider_credential');
            $table->string('key_version', 64);
            $table->text('credentials_enc');
            $table->enum('lifecycle', ['active', 'active_rotating', 'retiring', 'revoked'])->default('active');
            $table->timestamp('rotation_initiated_at')->nullable();
            $table->timestamp('retiring_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();

            $table->unique(['provider_config_id', 'credential_version'], 'uq_provider_credential_version');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('tenant_provider_credentials');
        Schema::dropIfExists('tenant_provider_configs');
    }
};
