<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\PatientVisit;
use App\Models\VisitAttachment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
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
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        if ($patientVisit->status === 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Cannot upload attachments to a completed visit.',
            ], 422);
        }

        // Enforce max 5 attachments per visit (Manual p. 80 / Legacy V1 rule)
        $currentCount = VisitAttachment::where('visit_id', $patientVisit->id)
            ->where('tenant_id', $tenantId)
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
        $fileSize = $file->getSize();
        $mimeType = $file->getMimeType();
        $extension = $file->getClientOriginalExtension() ?: 'jpg';

        $safeFilename = sprintf('%s_%s_%d.%s', $attachmentType, Str::random(12), $patientVisit->id, $extension);
        $storageDir = sprintf('tenants/%d/encounters/%d', $tenantId, $patientVisit->id);
        $storedPath = $file->storeAs($storageDir, $safeFilename, 'local');

        $attachment = DB::transaction(function () use (
            $tenantId,
            $patientVisit,
            $actor,
            $attachmentType,
            $caption,
            $description,
            $storedPath,
            $originalName,
            $fileSize,
            $mimeType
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
                'file_path' => $storedPath,
                'file_name' => $originalName,
                'file_size' => $fileSize,
                'mime_type' => $mimeType,
            ]);
        });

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
     * Securely serve an attachment image.
     */
    public function show(Request $request, int $visit, int $attachment): BinaryFileResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();

        $record = VisitAttachment::where('id', $attachment)
            ->where('visit_id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $record) {
            throw new NotFoundHttpException('Attachment not found.');
        }

        if (! Storage::disk('local')->exists($record->file_path)) {
            throw new NotFoundHttpException('Attachment file missing from storage.');
        }

        $fullPath = Storage::disk('local')->path($record->file_path);

        return response()->file($fullPath, [
            'Content-Type' => $record->mime_type ?: 'image/jpeg',
            'Content-Disposition' => 'inline; filename="'.$record->file_name.'"',
        ]);
    }

    /**
     * Delete an attachment from storage and database.
     */
    public function destroy(Request $request, int $visit, int $attachment): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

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

        // Verify doctor ownership or admin role
        if ($actor->role !== 'admin' && (int) $record->uploaded_by_user_id !== (int) $actor->id) {
            throw new AccessDeniedHttpException('You do not have permission to delete this attachment.');
        }

        if (Storage::disk('local')->exists($record->file_path)) {
            Storage::disk('local')->delete($record->file_path);
        }

        $record->delete();

        return response()->json([
            'success' => true,
            'message' => 'Attachment deleted successfully.',
        ]);
    }
}

