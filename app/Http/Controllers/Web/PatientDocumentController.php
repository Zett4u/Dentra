<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Document\Services\ClinicalAttachmentScannerService;
use App\Domains\Document\Services\MedicalDocumentStorageService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\VisitAttachment;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class PatientDocumentController extends Controller
{
    private const ALLOWED_CATEGORIES = [
        'xray',
        'before',
        'after',
        'clinical_photo',
        'consent',
        'id_document',
        'referral',
        'lab_result',
        'prescription',
        'document',
        'other',
    ];

    private const CLINICAL_IMAGE_CATEGORIES = [
        'xray',
        'before',
        'after',
        'clinical_photo',
    ];

    public function __construct(
        private readonly MedicalDocumentStorageService $storageService,
        private readonly SecurityAuditService $auditService,
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Upload a patient-level or visit-linked document.
     */
    public function store(Request $request, int|string $patient): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();

        // Enforce subscription write capability
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Uploading patient documents is disabled while the subscription is in read-only mode.');
        }

        $patientRecord = Patient::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('id', $patient)
            ->first();

        if (! $patientRecord || (int) $patientRecord->tenant_id !== $tenantId) {
            abort(404, 'Patient record not found.');
        }

        if ($patientRecord->isArchived() || $patientRecord->isDeceased()) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot upload documents to an archived or deceased patient record.');
        }

        $validated = $request->validate([
            'file' => ['required', 'file', 'max:10240', 'mimes:pdf,jpeg,jpg,png,webp'],
            'attachment_type' => ['nullable', 'string', 'in:'.implode(',', self::ALLOWED_CATEGORIES)],
            'caption' => ['nullable', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:1000'],
            'visit_id' => ['nullable', 'integer'],
            'activity_date' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $category = (string) ($validated['attachment_type'] ?? 'document');

        // Category-aware authorization
        if (in_array($category, self::CLINICAL_IMAGE_CATEGORIES, true)) {
            $canWriteClinical = $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext, $patientRecord);
            if (! $canWriteClinical) {
                abort(403, 'Insufficient capability to upload clinical imaging records.');
            }
        } else {
            $canEditPatient = $this->capabilityResolver->can($user, 'patients.edit', $tenantContext, $branchContext, $patientRecord)
                || $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext, $patientRecord);
            if (! $canEditPatient) {
                abort(403, 'Insufficient capability to upload patient documents.');
            }
        }

        $visitId = null;
        if (! empty($validated['visit_id'])) {
            $visit = PatientVisit::withoutGlobalScopes()
                ->where('id', $validated['visit_id'])
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patientRecord->id)
                ->first();

            if (! $visit) {
                abort(422, 'The specified clinical visit does not belong to this patient.');
            }
            if ($visit->status === 'completed') {
                abort(422, 'Cannot upload attachments directly to a completed encounter.');
            }
            $visitId = (int) $visit->id;
        }

        $file = $request->file('file');
        $originalFilename = $file->getClientOriginalName();
        $extension = strtolower((string) ($file->extension() ?: pathinfo($originalFilename, PATHINFO_EXTENSION) ?: 'pdf'));
        $safeBase = preg_replace('/[^A-Za-z0-9._-]/', '_', basename($originalFilename)) ?: ('document.'.$extension);
        $targetPath = sprintf('tenants/%d/patients/%d/documents/%s_%s', $tenantId, (int) $patientRecord->id, Str::uuid()->toString(), $safeBase);
        $resolvedBranchId = $branchContext?->getBranchId() ?? $patientRecord->primaryBranchAssignment?->branch_id ?? 1;

        $scan = app(ClinicalAttachmentScannerService::class)->quarantineValidateAndScanUpload(
            file: $file,
            tenantId: $tenantId,
            finalRelativePath: $targetPath,
            allowedExtensions: ['pdf', 'jpeg', 'jpg', 'png', 'webp'],
            fieldName: 'file',
            actorId: (int) $user->id,
            patientId: (int) $patientRecord->id,
            visitId: $visitId,
            branchId: (int) $resolvedBranchId,
        );

        if ($scan['status'] === VisitAttachment::SCAN_STATUS_INFECTED) {
            return response()->json([
                'success' => false,
                'error' => 'CLINICAL_ATTACHMENT_INFECTED',
                'message' => 'Document rejected because malware was detected during security scanning.',
            ], 422);
        }

        $attachment = VisitAttachment::create([
            'tenant_id' => $tenantId,
            'branch_id' => $resolvedBranchId,
            'visit_id' => $visitId,
            'patient_id' => (int) $patientRecord->id,
            'uploaded_by_user_id' => (int) $user->id,
            'attachment_type' => $category,
            'caption' => $validated['caption'] ?? null,
            'description' => $validated['description'] ?? null,
            'file_path' => $scan['storage_path'],
            'file_name' => $originalFilename,
            'file_size' => $scan['file_size'],
            'mime_type' => $scan['mime_type'],
            'sha256' => $scan['sha256'],
            'scan_status' => $scan['status'],
            'scanned_at' => $scan['scanned_at'],
            'scan_engine' => $scan['scan_engine'],
            'scan_error_reason' => $scan['scan_error_reason'],
        ]);

        if (! empty($validated['activity_date'])) {
            $attachment->created_at = CarbonImmutable::parse($validated['activity_date'], 'Asia/Manila')->setTimeFrom(now());
            $attachment->save();
        }

        if ($scan['status'] !== VisitAttachment::SCAN_STATUS_CLEAN) {
            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: 'clinical_attachment.scan_failed',
                tenantId: $tenantId,
                resourceType: 'visit_attachment',
                resourceId: (int) $attachment->id,
                context: [
                    'patient_id' => (int) $patientRecord->id,
                    'branch_id' => (int) $resolvedBranchId,
                    'visit_id' => $visitId,
                    'sha256' => $scan['sha256'],
                    'scan_engine' => $scan['scan_engine'],
                    'reason' => $scan['scan_error_reason'],
                ]
            );

            return response()->json([
                'success' => false,
                'error' => 'CLINICAL_ATTACHMENT_SCAN_UNAVAILABLE',
                'message' => 'Malware scanner is temporarily unavailable. Document remains quarantined and inaccessible until scanned clean.',
                'document_id' => (int) $attachment->id,
                'scan_status' => $attachment->scan_status,
            ], 503);
        }

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'patient_document.uploaded',
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: (int) $attachment->id,
            context: [
                'patient_id' => (int) $patientRecord->id,
                'visit_id' => $visitId,
                'attachment_type' => $category,
                'file_name' => $originalFilename,
                'file_size' => $scan['file_size'],
                'sha256' => $scan['sha256'],
                'scan_status' => $attachment->scan_status,
                'branch_id' => $branchContext?->getBranchId(),
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Document uploaded successfully.',
            'document' => [
                'id' => (int) $attachment->id,
                'visit_id' => $attachment->visit_id ? (int) $attachment->visit_id : null,
                'visit_date' => $attachment->visit ? ($attachment->visit->started_at ?? $attachment->visit->created_at)?->format('Y-m-d') : 'Patient File',
                'attachment_type' => (string) $attachment->attachment_type,
                'caption' => $attachment->caption,
                'description' => $attachment->description,
                'file_name' => (string) $attachment->file_name,
                'file_size' => (int) ($attachment->file_size ?? 0),
                'mime_type' => (string) $attachment->mime_type,
                'uploader_name' => $user->name,
                'uploaded_at' => $attachment->created_at?->toIso8601String(),
                'view_url' => '/app/patients/'.$patientRecord->id.'/documents/'.$attachment->id,
                'download_url' => '/app/patients/'.$patientRecord->id.'/documents/'.$attachment->id.'?download=1',
            ],
        ], 201);
    }

    /**
     * Stream or download a document securely with X-Content-Type-Options: nosniff.
     */
    public function show(Request $request, int|string $patient, int|string $document): Response
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();

        $patientRecord = Patient::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('id', $patient)
            ->first();

        if (! $patientRecord || (int) $patientRecord->tenant_id !== $tenantId) {
            abort(404, 'Patient record not found.');
        }

        $attachment = VisitAttachment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientRecord->id)
            ->where('id', $document)
            ->first();

        if (! $attachment) {
            abort(404, 'Document record not found.');
        }

        // Category-aware access authorization
        if (in_array($attachment->attachment_type, self::CLINICAL_IMAGE_CATEGORIES, true)) {
            $canReadClinical = $this->capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext, $patientRecord)
                || $this->capabilityResolver->can($user, 'clinical_records.read_limited', $tenantContext, $branchContext, $patientRecord);
            if (! $canReadClinical) {
                abort(403, 'Insufficient capability to view clinical imaging documents.');
            }
        } elseif (in_array($attachment->attachment_type, ['lab_result', 'prescription'], true)) {
            $canRead = $this->capabilityResolver->can($user, 'patients.view', $tenantContext, $branchContext, $patientRecord)
                || $this->capabilityResolver->can($user, 'clinical_records.read_limited', $tenantContext, $branchContext, $patientRecord)
                || $this->capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext, $patientRecord);
            if (! $canRead) {
                abort(403, 'Insufficient capability to view diagnostic records.');
            }
        } else {
            $canView = $this->capabilityResolver->can($user, 'patients.view', $tenantContext, $branchContext, $patientRecord)
                || $this->capabilityResolver->can($user, 'patient_portal.delegated_view', $tenantContext, $branchContext, $patientRecord);
            if (! $canView) {
                abort(403, 'Insufficient capability to view patient documents.');
            }
        }

        app(ClinicalAttachmentScannerService::class)->assertDownloadAllowed($attachment, (int) $user->id);

        if (! Storage::disk('local')->exists($attachment->file_path)) {
            abort(404, 'Document storage file not found.');
        }

        $fullPath = Storage::disk('local')->path($attachment->file_path);
        $cleanFileName = preg_replace('/[^A-Za-z0-9._-]/', '_', (string) $attachment->file_name);
        $isDownload = $request->query('download') === '1' || $request->has('download');
        $disposition = $isDownload ? 'attachment' : 'inline';

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'patient_document.viewed',
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: (int) $attachment->id,
            context: [
                'patient_id' => (int) $patientRecord->id,
                'file_name' => $cleanFileName,
                'download' => $isDownload,
            ]
        );

        return response()->file($fullPath, [
            'Content-Type' => $attachment->mime_type ?: 'application/octet-stream',
            'Content-Disposition' => "{$disposition}; filename=\"{$cleanFileName}\"",
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store, max-age=0',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Archive or delete a patient document.
     */
    public function destroy(Request $request, int|string $patient, int|string $document): JsonResponse
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Deleting documents is disabled while the subscription is in read-only mode.');
        }

        $patientRecord = Patient::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('id', $patient)
            ->first();

        if (! $patientRecord || (int) $patientRecord->tenant_id !== $tenantId) {
            abort(404, 'Patient record not found.');
        }

        if ($patientRecord->isArchived() || $patientRecord->isDeceased()) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot delete documents from an archived or deceased patient record.');
        }

        $attachment = VisitAttachment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientRecord->id)
            ->where('id', $document)
            ->first();

        if (! $attachment) {
            abort(404, 'Document record not found.');
        }

        $actorRole = $tenantContext->getRole() ?: $user->role;
        $isTenantAdmin = in_array($actorRole, ['org_owner', 'admin'], true);

        if (in_array($attachment->attachment_type, self::CLINICAL_IMAGE_CATEGORIES, true)) {
            $canDelete = $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext, $patientRecord);
        } else {
            $canDelete = $this->capabilityResolver->can($user, 'patients.edit', $tenantContext, $branchContext, $patientRecord)
                || $this->capabilityResolver->can($user, 'clinical_records.write', $tenantContext, $branchContext, $patientRecord);
        }

        if (! $canDelete) {
            abort(403, 'You do not have permission to delete this document.');
        }

        if ($attachment->visit_id) {
            $visit = PatientVisit::withoutGlobalScopes()->find($attachment->visit_id);
            if ($visit && $visit->status === 'completed' && ! $isTenantAdmin) {
                return response()->json([
                    'success' => false,
                    'message' => 'Cannot delete attachments from a completed clinical visit.',
                ], 422);
            }
        }

        if (Storage::disk('local')->exists($attachment->file_path)) {
            Storage::disk('local')->delete($attachment->file_path);
        }

        $attachmentId = (int) $attachment->id;
        $attachment->delete();

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'patient_document.deleted',
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: $attachmentId,
            context: [
                'patient_id' => (int) $patientRecord->id,
                'file_name' => $attachment->file_name,
                'branch_id' => $branchContext?->getBranchId(),
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Document deleted successfully.',
        ]);
    }
}
