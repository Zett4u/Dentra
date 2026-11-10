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
        // 1. Trust and cryptographic credentials for Satellite Pairing
        Schema::create('satellite_pairing_trust', function (Blueprint $table) {
            $table->id();
            $table->string('deployment_uuid', 64)->unique();
            $table->string('deployment_name', 128);
            $table->string('environment', 32)->default('local');
            $table->string('satellite_public_key', 128);
            $table->text('satellite_private_key_ciphertext'); // Encrypted at rest via Crypt::encryptString
            $table->string('central_issuer', 255)->nullable();
            $table->string('central_public_key', 128)->nullable();
            $table->string('central_signing_kid', 64)->nullable();
            $table->string('central_fingerprint', 128)->nullable();
            $table->string('pairing_status', 32)->default('unpaired'); // unpaired, pending, paired, connected, revoked, degraded
            $table->timestamp('last_successful_sync_at')->nullable();
            $table->text('last_error_message')->nullable();
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index('pairing_status');
        });

        // 2. Sanitized machine-to-machine and connection audit log (ZERO secrets, ZERO PHI)
        Schema::create('satellite_connection_logs', function (Blueprint $table) {
            $table->id();
            $table->string('event_type', 64);
            $table->string('direction', 16)->default('internal'); // inbound, outbound, internal
            $table->string('status', 32)->default('success'); // success, failure, warning
            $table->integer('latency_ms')->nullable();
            $table->string('endpoint', 255)->nullable();
            $table->json('payload_summary')->nullable(); // Non-secret sanitized summary
            $table->string('ip_address', 45)->nullable();
            $table->unsignedBigInteger('actor_user_id')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['event_type', 'created_at']);
            $table->index('status');
        });

        // 3. Platform Operator flag on users table
        if (! Schema::hasColumn('users', 'is_platform_operator')) {
            Schema::table('users', function (Blueprint $table) {
                $table->boolean('is_platform_operator')->default(false)->after('role');
                $table->index('is_platform_operator');
            });
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        if (Schema::hasColumn('users', 'is_platform_operator')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropIndex(['is_platform_operator']);
                $table->dropColumn('is_platform_operator');
            });
        }

        Schema::dropIfExists('satellite_connection_logs');
        Schema::dropIfExists('satellite_pairing_trust');
    }
};

