<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Alter visit_attachments to support standalone patient documents (nullable visit_id)
     * and wider attachment_type (varchar 40).
     */
    public function up(): void
    {
        Schema::table('visit_attachments', function (Blueprint $table) {
            $table->unsignedBigInteger('visit_id')->nullable()->change();
            $table->string('attachment_type', 40)->default('other')->change();
            $table->index(['tenant_id', 'patient_id', 'attachment_type'], 'idx_visit_att_tenant_patient_type');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('visit_attachments', function (Blueprint $table) {
            $table->dropIndex('idx_visit_att_tenant_patient_type');
            $table->enum('attachment_type', ['xray', 'before', 'after', 'clinical_photo', 'other'])->default('other')->change();
            $table->unsignedBigInteger('visit_id')->nullable(false)->change();
        });
    }
};
