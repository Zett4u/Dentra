<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointment_status_histories', function (Blueprint $table) {
            $table->dropForeign(['actor_user_id']);
        });

        Schema::table('appointment_status_histories', function (Blueprint $table) {
            $table->foreignId('actor_user_id')->nullable()->change();
            $table->string('actor_type', 24)->default('user')->after('actor_user_id');
            $table->foreignId('actor_patient_id')->nullable()->after('actor_type')->constrained('patients')->nullOnDelete();
            $table->string('source', 48)->nullable()->after('actor_patient_id');

            $table->foreign('actor_user_id')->references('id')->on('users')->nullOnDelete();
            $table->index(['tenant_id', 'actor_type', 'actor_patient_id'], 'idx_ash_tenant_actor_patient');
        });
    }

    public function down(): void
    {
        Schema::table('appointment_status_histories', function (Blueprint $table) {
            $table->dropIndex('idx_ash_tenant_actor_patient');
            $table->dropForeign(['actor_patient_id']);
            $table->dropForeign(['actor_user_id']);
            $table->dropColumn(['actor_type', 'actor_patient_id', 'source']);
        });

        Schema::table('appointment_status_histories', function (Blueprint $table) {
            $table->foreignId('actor_user_id')->nullable(false)->change();
            $table->foreign('actor_user_id')->references('id')->on('users')->cascadeOnDelete();
        });
    }
};
