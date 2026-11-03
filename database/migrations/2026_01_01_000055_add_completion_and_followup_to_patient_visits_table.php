<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-09.4: Add visit completion, explicit follow-up decision, and financial closure tracking
     * to patient_visits table according to Dominguez Dental Aesthetics working manual pp. 89–95.
     */
    public function up(): void
    {
        Schema::table('patient_visits', function (Blueprint $table) {
            $table->string('follow_up_decision')->nullable()->after('completed_at'); // 'none', 'scheduled', 'recall'
            $table->date('follow_up_date')->nullable()->after('follow_up_decision');
            $table->text('follow_up_notes')->nullable()->after('follow_up_date');
            $table->foreignId('follow_up_appointment_id')->nullable()->after('follow_up_notes')->constrained('appointments')->nullOnDelete();
            $table->text('clinical_summary')->nullable()->after('chief_complaint');
            $table->string('receipt_number')->nullable()->after('follow_up_appointment_id');
            $table->decimal('total_billed', 10, 2)->default(0.00)->after('receipt_number');
            $table->decimal('total_paid', 10, 2)->default(0.00)->after('total_billed');
            $table->decimal('balance_due', 10, 2)->default(0.00)->after('total_paid');

            $table->index(['tenant_id', 'follow_up_decision'], 'idx_visits_followup_decision');
            $table->index(['tenant_id', 'receipt_number'], 'idx_visits_receipt_num');
        });
    }

    public function down(): void
    {
        Schema::table('patient_visits', function (Blueprint $table) {
            $table->dropForeign(['follow_up_appointment_id']);
            $table->dropIndex('idx_visits_followup_decision');
            $table->dropIndex('idx_visits_receipt_num');
            $table->dropColumn([
                'follow_up_decision',
                'follow_up_date',
                'follow_up_notes',
                'follow_up_appointment_id',
                'clinical_summary',
                'receipt_number',
                'total_billed',
                'total_paid',
                'balance_due',
            ]);
        });
    }
};

