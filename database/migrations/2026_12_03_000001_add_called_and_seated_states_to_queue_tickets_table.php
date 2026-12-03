<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE `queue_tickets` MODIFY `status` ENUM('pending','waiting','called','seated','current','done','cancelled') NOT NULL DEFAULT 'waiting'");
        }

        Schema::table('queue_tickets', function (Blueprint $table) {
            if (! Schema::hasColumn('queue_tickets', 'called_at')) {
                $table->dateTime('called_at')->nullable()->after('check_in_time');
            }
            if (! Schema::hasColumn('queue_tickets', 'seated_at')) {
                $table->dateTime('seated_at')->nullable()->after('called_at');
            }
        });
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::table('queue_tickets')->whereIn('status', ['called', 'seated'])->update(['status' => 'waiting']);
            DB::statement("ALTER TABLE `queue_tickets` MODIFY `status` ENUM('pending','waiting','current','done','cancelled') NOT NULL DEFAULT 'waiting'");
        }

        Schema::table('queue_tickets', function (Blueprint $table) {
            if (Schema::hasColumn('queue_tickets', 'seated_at')) {
                $table->dropColumn('seated_at');
            }
            if (Schema::hasColumn('queue_tickets', 'called_at')) {
                $table->dropColumn('called_at');
            }
        });
    }
};
