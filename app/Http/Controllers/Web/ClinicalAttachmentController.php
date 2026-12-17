<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Document\Services\ClinicalAttachmentScannerService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ClinicalAttachmentController extends Controller
{
    /**
     * Upload an attachment for an open encounter visit (Max 5 images per visit).
     */
    public function store(Request $request, int $visit): JsonResponse
    {
        [$tenantContext, $branchContext, $tenantId, $branchId, $actor, $patientVisit] = $this->resolveAuthorizedWriteContext($request, $visit, 'upload');

        if ($patientVisit->status === 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Cannot upload attachments to a completed visit.',
            ], 422);
        }

        // Enforce max 5 active attachments per visit (Manual p. 80 / Legacy V1 rule)
        $currentCount = VisitAttachment::where('visit_id', $patientVisit->id)
            ->where('tenant_id', $tenantId)
            ->where('scan_status', '!=', VisitAttachment::SCAN_STATUS_INFECTED)
            ->count();

        if ($currentCount >= 5) {
            return response()->json([
                'success' => false,
                'message' => 'Maximum 5 attachments per visit. Remove an existing image first.',
            ], 422);
        }

        $validated = $request->validate([
            'file' => ['required', 'file', 'mimes:jpeg,jpg,png,webp,gif', 'max:10240'], // 10MB max
            'attachment_type' => ['nullable', 'string', 'in:xray,before,after,clinical_photo,other'],
            'caption' => ['nullable', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:1000'],
        ]);

        $file = $request->file('file');
        $attachmentType = $validated['attachment_type'] ?? 'other';
        $caption = $validated['caption'] ?? '';
        $description = $validated['description'] ?? null;
        $originalName = $file->getClientOriginalName();
        $extension = $file->extension() ?: 'jpg';

        $safeFilename = sprintf('%s_%s_%d.%s', $attachmentType, Str::random(12), $patientVisit->id, $extension);
        $targetRelativePath = sprintf('tenants/%d/encounters/%d/%s', $tenantId, $patientVisit->id, $safeFilename);

        $scan = app(ClinicalAttachmentScannerService::class)->quarantineValidateAndScanUpload(
            file: $file,
            tenantId: $tenantId,
            finalRelativePath: $targetRelativePath,
            allowedExtensions: ['jpeg', 'jpg', 'png', 'webp', 'gif'],
            fieldName: 'file',
            actorId: (int) $actor->id,
            patientId: (int) $patientVisit->patient_id,
            visitId: (int) $patientVisit->id,
            branchId: (int) $patientVisit->branch_id,
        );

        if ($scan['status'] === VisitAttachment::SCAN_STATUS_INFECTED) {
            return response()->json([
                'success' => false,
                'error' => 'CLINICAL_ATTACHMENT_INFECTED',
                'message' => 'Attachment rejected because malware was detected during security scanning.',
            ], 422);
        }

        $attachment = DB::transaction(function () use (
            $tenantId,
            $patientVisit,
            $actor,
            $attachmentType,
            $caption,
            $description,
            $originalName,
            $scan
        ) {
            return VisitAttachment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $patientVisit->branch_id,
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'uploaded_by_user_id' => $actor->id,
                'attachment_type' => $attachmentType,
                'caption' => $caption,
                'description' => $description,
                'file_path' => $scan['storage_path'],
                'file_name' => $originalName,
                'file_size' => $scan['file_size'],
                'mime_type' => $scan['mime_type'],
                'sha256' => $scan['sha256'],
                'scan_status' => $scan['status'],
                'scanned_at' => $scan['scanned_at'],
                'scan_engine' => $scan['scan_engine'],
                'scan_error_reason' => $scan['scan_error_reason'],
            ]);
        });

        if ($scan['status'] !== VisitAttachment::SCAN_STATUS_CLEAN) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'clinical_attachment.scan_failed',
                tenantId: $tenantId,
                resourceType: 'visit_attachment',
                resourceId: $attachment->id,
                context: [
                    'visit_id' => $patientVisit->id,
                    'patient_id' => $patientVisit->patient_id,
                    'branch_id' => $patientVisit->branch_id,
                    'sha256' => $scan['sha256'],
                    'scan_engine' => $scan['scan_engine'],
                    'reason' => $scan['scan_error_reason'],
                ]
            );

            return response()->json([
                'success' => false,
                'error' => 'CLINICAL_ATTACHMENT_SCAN_UNAVAILABLE',
                'message' => 'Malware scanner is temporarily unavailable. Attachment remains quarantined and inaccessible until scanned clean.',
                'attachment_id' => $attachment->id,
                'scan_status' => $attachment->scan_status,
            ], 503);
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinical_attachment.uploaded',
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: $attachment->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'attachment_type' => $attachment->attachment_type,
                'mime_type' => $attachment->mime_type,
                'sha256' => $attachment->sha256,
                'scan_status' => $attachment->scan_status,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Attachment uploaded successfully.',
            'attachment' => [
                'id' => $attachment->id,
                'attachment_type' => $attachment->attachment_type,
                'caption' => $attachment->caption,
                'description' => $attachment->description,
                'file_name' => $attachment->file_name,
                'file_size' => $attachment->file_size,
                'mime_type' => $attachment->mime_type,
                'view_url' => route('app.clinical.attachments.show', ['visit' => $patientVisit->id, 'attachment' => $attachment->id]),
                'uploaded_at' => $attachment->created_at->toIso8601String(),
                'uploader_name' => $actor->name,
            ],
        ], 201);
    }

    /**
     * Securely serve an attachment image with tenant and branch isolation.
     */
    public function show(Request $request, int $visit, int $attachment): BinaryFileResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $record = VisitAttachment::where('id', $attachment)
            ->where('visit_id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $record) {
            throw new NotFoundHttpException('Attachment not found.');
        }

        // Branch Isolation: Restrict to current branch unless org admin bypass
        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $record->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical attachment access is forbidden.');
        }

        // Confidentiality & capability check
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, false);

        $actor = $request->user();
        $capabilityResolver = app(CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $canRead = $actor && (
            $isSoloPracticeAdmin
            || $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)
            || ($actor->isVerifiedDentist($tenantId) && (! ($branchContext->isOrgAdminBypass() ?? false)))
        );

        if (! $canRead) {
            abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Caller lacks clinical authorization to access medical images.');
        }

        app(ClinicalAttachmentScannerService::class)->assertDownloadAllowed($record, (int) $actor->id);

        $localDisk = Storage::disk('local');
        $fullPath = $localDisk->path($record->file_path);

        if (! $localDisk->exists($record->file_path) || ! is_readable($fullPath)) {
            if (file_exists($fullPath) && ! is_readable($fullPath)) {
                Log::warning('Clinical attachment exists on disk but is unreadable by web worker.', [
                    'tenant_id' => $tenantId,
                    'visit_attachment_id' => $record->id,
                    'file_path' => $record->file_path,
                ]);
            }

            throw new NotFoundHttpException('Attachment file missing from storage.');
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinical_attachment.viewed',
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: $record->id,
            context: [
                'visit_id' => $record->visit_id,
                'patient_id' => $record->patient_id,
                'branch_id' => $record->branch_id,
            ]
        );

        $safeDownloadName = preg_replace('/[^A-Za-z0-9._-]/', '_', basename((string) ($record->file_name ?: 'attachment.jpg'))) ?: 'attachment.jpg';

        return response()->file($fullPath, [
            'Content-Type' => $record->mime_type ?: 'image/jpeg',
            'Content-Disposition' => 'inline; filename="'.$safeDownloadName.'"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store, max-age=0',
        ]);
    }

    /**
     * Delete an attachment from storage and database.
     */
    public function destroy(Request $request, int $visit, int $attachment): JsonResponse
    {
        [$tenantContext, $branchContext, $tenantId, $branchId, $actor, $patientVisit] = $this->resolveAuthorizedWriteContext($request, $visit, 'delete');

        if ($patientVisit->status === 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Cannot delete attachments from a completed visit.',
            ], 422);
        }

        $record = VisitAttachment::where('id', $attachment)
            ->where('visit_id', $patientVisit->id)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $record) {
            throw new NotFoundHttpException('Attachment not found.');
        }

        // DEF-S4-02: Use active tenant membership role instead of global $actor->role
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isTenantAdmin = in_array($actorRole, ['org_owner', 'admin'], true);
        $isOwner = (int) $record->uploaded_by_user_id === (int) $actor->id;
        $isTreatingDoctor = (int) $patientVisit->treating_doctor_id === (int) $actor->id || (int) $patientVisit->doctor_id === (int) $actor->id;

        if (! $isTenantAdmin && ! $isOwner && ! $isTreatingDoctor) {
            throw new AccessDeniedHttpException('You do not have permission to delete this attachment.');
        }

        if (Storage::disk('local')->exists($record->file_path)) {
            Storage::disk('local')->delete($record->file_path);
        }

        $recordId = $record->id;
        $record->delete();

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinical_attachment.deleted',
            tenantId: $tenantId,
            resourceType: 'visit_attachment',
            resourceId: $recordId,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Attachment deleted successfully.',
        ]);
    }

    /**
     * Resolve and authorize tenant, branch, subscription write status, and verified dentist authority.
     *
     * @return array{0: TenantContext, 1: BranchContext, 2: int, 3: int, 4: User, 5: PatientVisit}
     */
    private function resolveAuthorizedWriteContext(Request $request, int $visit, string $verb): array
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $this->assertClinicalWriteAllowed($tenantId);

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical encounter access is forbidden.');
        }

        $actor = $request->user();

        $capabilityResolver = app(CapabilityResolver::class);
        if (! $actor || ! DentistProfile::canOperateClinicalWorkflow($tenantId, (int) $actor->id, (int) $branchContext->getBranchId(), true) || ! $capabilityResolver->can($actor, 'clinical_records.write', $tenantContext, $branchContext)) {
            abort(403, "UNAUTHORIZED_CLINICAL_ATTACHMENT: Only a verified dentist or authorized All-in-One account may {$verb} clinical attachments.");
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();
        if ($tenantTracksBranches && $branchId > 0 && ! ($branchContext->isOrgAdminBypass() ?? false) && ! $actor->getActiveBranchMembership($tenantId, $branchId)) {
            abort(403, 'Doctor does not hold active membership in the selected branch.');
        }

        return [$tenantContext, $branchContext, $tenantId, $branchId, $actor, $patientVisit];
    }

    private function assertClinicalWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, true);
    }
}
