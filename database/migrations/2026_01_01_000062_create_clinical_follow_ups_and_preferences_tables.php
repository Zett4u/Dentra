<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Master Implementation Directive (Nov 2026) — Additive Schema:
     * 1. Clinic-Selectable Default Clinical Chart & Preferences on `tenants`
     * 2. Clinical Follow-Ups & Recalls (`clinical_follow_ups` & `clinical_followup_logs`)
     * 3. Complete Legacy Digital Index Card fields (`remarks`, `status`, `previous_balance`) on `visit_treatment_ledgers`
     * 4. Dentist-Grade Odontogram fields (`dentition_type`, `treatment_status`, `linked_ledger_id`) on `patient_tooth_records`
     * 5. Transactional Email Delivery Tracking fields (`event_type`, `subject_summary`, `resource_type`, `resource_id`, `patient_id`, `triggered_by_user_id`) on `notification_deliveries`
     */
    public function up(): void
    {
        // 1. Clinic-Selectable Default Clinical Chart & Preferences
        Schema::table('tenants', function (Blueprint $table) {
            if (! Schema::hasColumn('tenants', 'default_clinical_chart')) {
                $table->string('default_clinical_chart', 30)->default('split')->after('currency'); // 'digital_index_card', 'odontogram', 'split'
            }
            if (! Schema::hasColumn('tenants', 'clinical_preferences')) {
                $table->json('clinical_preferences')->nullable()->after('default_clinical_chart');
            }
        });

        // 2. Clinical Follow-Ups & Recalls
        if (! Schema::hasTable('clinical_follow_ups')) {
            Schema::create('clinical_follow_ups', function (Blueprint $table) {
                $table->id();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
                $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
                $table->foreignId('source_visit_id')->nullable()->constrained('patient_visits')->nullOnDelete();
                $table->foreignId('source_appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
                $table->foreignId('linked_appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
                $table->foreignId('responsible_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('followup_type', 40)->default('post_treatment'); // post_treatment, treatment_plan, recall, confirmation, missed_visit, balance_followup
                $table->date('recommended_due_date');
                $table->string('interval_label', 60)->nullable(); // e.g. '1 week', '2 weeks', '1 month', '3 months', '6 months'
                $table->string('status', 30)->default('scheduled'); // scheduled, contacted, awaiting_response, confirmed, completed, declined, cancelled
                $table->text('notes')->nullable();
                $table->text('outcome_notes')->nullable();
                $table->string('cancellation_reason', 255)->nullable();
                $table->timestamp('last_contacted_at')->nullable();
                $table->timestamp('patient_response_at')->nullable();
                $table->timestamp('last_reminded_at')->nullable();
                $table->unsignedInteger('reminder_count')->default(0);
                $table->timestamp('completed_at')->nullable();
                $table->timestamp('cancelled_at')->nullable();
                $table->string('idempotency_key', 64)->nullable();
                $table->timestamps();

                $table->index(['tenant_id', 'branch_id', 'status'], 'idx_cf_tenant_branch_status');
                $table->index(['tenant_id', 'patient_id', 'status'], 'idx_cf_tenant_patient_status');
                $table->index(['tenant_id', 'recommended_due_date', 'status'], 'idx_cf_tenant_due_status');
                $table->index(['tenant_id', 'responsible_user_id'], 'idx_cf_tenant_resp_user');
                $table->unique(['tenant_id', 'idempotency_key'], 'uq_cf_tenant_idempotency');
            });
        }

        if (! Schema::hasTable('clinical_followup_logs')) {
            Schema::create('clinical_followup_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
                $table->foreignId('clinical_follow_up_id')->constrained('clinical_follow_ups')->cascadeOnDelete();
                $table->foreignId('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('action', 50); // created, contacted, reminded, response_recorded, linked_appointment, reassigned, completed, declined, cancelled
                $table->string('from_status', 30)->nullable();
                $table->string('to_status', 30)->nullable();
                $table->text('notes')->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->index(['tenant_id', 'clinical_follow_up_id'], 'idx_cfl_tenant_followup');
            });
        }

        // 3. Complete Legacy Digital Index Card fields
        Schema::table('visit_treatment_ledgers', function (Blueprint $table) {
            if (! Schema::hasColumn('visit_treatment_ledgers', 'remarks')) {
                $table->text('remarks')->nullable()->after('finding');
            }
            if (! Schema::hasColumn('visit_treatment_ledgers', 'status')) {
                $table->string('status', 30)->default('in_progress')->after('paid_amount'); // planned, in_progress, completed, locked
            }
            if (! Schema::hasColumn('visit_treatment_ledgers', 'previous_balance')) {
                $table->decimal('previous_balance', 10, 2)->default(0.00)->after('paid_amount');
            }
        });

        // 4. Dentist-Grade Odontogram fields (Permanent 11-48 & Primary/Deciduous 51-85, Findings vs Treatments)
        Schema::table('patient_tooth_records', function (Blueprint $table) {
            if (! Schema::hasColumn('patient_tooth_records', 'dentition_type')) {
                $table->string('dentition_type', 20)->default('permanent')->after('tooth_number'); // permanent, primary
            }
            if (! Schema::hasColumn('patient_tooth_records', 'treatment_status')) {
                $table->string('treatment_status', 30)->default('existing')->after('condition'); // existing, proposed, in_progress, completed
            }
            if (! Schema::hasColumn('patient_tooth_records', 'procedure_name')) {
                $table->string('procedure_name', 191)->nullable()->after('treatment_status');
            }
            if (! Schema::hasColumn('patient_tooth_records', 'linked_ledger_id')) {
                $table->unsignedBigInteger('linked_ledger_id')->nullable()->after('visit_id')->index();
            }
        });

        // 5. Transactional Email Delivery Tracking fields on `notification_deliveries`
        Schema::table('notification_deliveries', function (Blueprint $table) {
            if (! Schema::hasColumn('notification_deliveries', 'branch_id')) {
                $table->unsignedBigInteger('branch_id')->nullable()->after('tenant_id')->index();
            }
            if (! Schema::hasColumn('notification_deliveries', 'patient_id')) {
                $table->unsignedBigInteger('patient_id')->nullable()->after('branch_id')->index();
            }
            if (! Schema::hasColumn('notification_deliveries', 'event_type')) {
                $table->string('event_type', 60)->nullable()->after('channel')->index(); // appointment.created, appointment.confirmed, appointment.rescheduled, appointment.cancelled, appointment.reminder, followup.reminder, billing.receipt
            }
            if (! Schema::hasColumn('notification_deliveries', 'subject_summary')) {
                $table->string('subject_summary', 255)->nullable()->after('recipient_reference');
            }
            if (! Schema::hasColumn('notification_deliveries', 'resource_type')) {
                $table->string('resource_type', 50)->nullable()->after('subject_summary');
            }
            if (! Schema::hasColumn('notification_deliveries', 'resource_id')) {
                $table->unsignedBigInteger('resource_id')->nullable()->after('resource_type');
            }
            if (! Schema::hasColumn('notification_deliveries', 'triggered_by_user_id')) {
                $table->unsignedBigInteger('triggered_by_user_id')->nullable()->after('resource_id');
            }
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('clinical_followup_logs');
        Schema::dropIfExists('clinical_follow_ups');
    }
};

