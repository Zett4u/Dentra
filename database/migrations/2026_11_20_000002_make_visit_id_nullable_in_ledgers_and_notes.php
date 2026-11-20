<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Support standalone patient clinical records (direct Patient Records workspace)
     * by making visit_id nullable in visit_treatment_ledgers and clinical_notes.
     */
    public function up(): void
    {
        Schema::table('visit_treatment_ledgers', function (Blueprint $table) {
            $table->unsignedBigInteger('visit_id')->nullable()->change();
        });

        Schema::table('clinical_notes', function (Blueprint $table) {
            $table->unsignedBigInteger('visit_id')->nullable()->change();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('clinical_notes', function (Blueprint $table) {
            $table->unsignedBigInteger('visit_id')->nullable(false)->change();
        });

        Schema::table('visit_treatment_ledgers', function (Blueprint $table) {
            $table->unsignedBigInteger('visit_id')->nullable(false)->change();
        });
    }
};
