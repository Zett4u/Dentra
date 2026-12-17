<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Document\Services\ClinicalAttachmentScannerService;
use App\Models\VisitAttachment;
use Illuminate\Console\Command;

class ClinicalAttachmentsRescanCommand extends Command
{
    protected $signature = 'clinical-attachments:rescan
        {--tenant= : Optional tenant ID scope}
        {--limit=100 : Maximum quarantined/error attachments to process in one batch}
        {--json : Emit machine-readable JSON summary}';

    protected $description = 'Retry malware scanning for quarantined pending/scan_error clinical attachments and emit operational summary';

    public function handle(ClinicalAttachmentScannerService $scanner): int
    {
        $query = VisitAttachment::withoutGlobalScopes()
            ->whereIn('scan_status', [
                VisitAttachment::SCAN_STATUS_PENDING,
                VisitAttachment::SCAN_STATUS_SCAN_ERROR,
            ])
            ->orderBy('id');

        $tenantOption = $this->option('tenant');
        if (is_numeric($tenantOption) && (int) $tenantOption > 0) {
            $query->where('tenant_id', (int) $tenantOption);
        }

        $limit = max(1, min(1000, (int) $this->option('limit')));
        $records = $query->limit($limit)->get();

        $summary = [
            'processed' => 0,
            'clean' => 0,
            'infected' => 0,
            'scan_error' => 0,
        ];

        foreach ($records as $attachment) {
            $updated = $scanner->rescanQuarantinedAttachment($attachment);
            $summary['processed']++;

            if ($updated->scan_status === VisitAttachment::SCAN_STATUS_CLEAN) {
                $summary['clean']++;
            } elseif ($updated->scan_status === VisitAttachment::SCAN_STATUS_INFECTED) {
                $summary['infected']++;
            } else {
                $summary['scan_error']++;
            }
        }

        if ($this->option('json')) {
            $this->line(json_encode($summary, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
        } else {
            $this->info(sprintf(
                'Processed %d quarantined attachments (clean=%d, infected=%d, scan_error=%d).',
                $summary['processed'],
                $summary['clean'],
                $summary['infected'],
                $summary['scan_error']
            ));
        }

        return $summary['scan_error'] > 0 ? self::FAILURE : self::SUCCESS;
    }
}
