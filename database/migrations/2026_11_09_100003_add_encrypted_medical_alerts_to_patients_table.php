<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('patients', function (Blueprint $table) {
            $table->longText('allergies_ciphertext')->nullable()->after('intake_source');
            $table->longText('medical_alerts_ciphertext')->nullable()->after('allergies_ciphertext');
            $table->foreignId('medical_alerts_updated_by_user_id')
                ->nullable()
                ->after('medical_alerts_ciphertext')
                ->constrained('users')
                ->nullOnDelete();
            $table->timestamp('medical_alerts_updated_at')
                ->nullable()
                ->after('medical_alerts_updated_by_user_id');
        });
    }

    public function down(): void
    {
        Schema::table('patients', function (Blueprint $table) {
            $table->dropForeign(['medical_alerts_updated_by_user_id']);
            $table->dropColumn([
                'allergies_ciphertext',
                'medical_alerts_ciphertext',
                'medical_alerts_updated_by_user_id',
                'medical_alerts_updated_at',
            ]);
        });
    }
};
