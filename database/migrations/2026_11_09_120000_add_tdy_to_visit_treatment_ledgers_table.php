<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Legacy Digital Index Card TDY ("Today's Visit") flag parity.
     */
    public function up(): void
    {
        Schema::table('visit_treatment_ledgers', function (Blueprint $table) {
            if (! Schema::hasColumn('visit_treatment_ledgers', 'tdy')) {
                $table->boolean('tdy')->default(false)->after('status');
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('visit_treatment_ledgers', function (Blueprint $table) {
            if (Schema::hasColumn('visit_treatment_ledgers', 'tdy')) {
                $table->dropColumn('tdy');
            }
        });
    }
};

