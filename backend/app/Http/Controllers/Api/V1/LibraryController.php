<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DownloadFile;
use App\Models\DownloadJob;
use App\Services\AuditLogger;
use App\Services\MediaEngineClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;

class LibraryController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $vaultOnly = $request->boolean('vault');
        $query = DownloadFile::query()->where('user_id', $user->id);

        if ($vaultOnly) {
            $pinHash = $user->settings?->vault_pin_hash;
            $providedPin = (string) $request->header('X-Vault-Pin', '');
            if ($pinHash && ! hash_equals($pinHash, hash('sha256', config('app.key').'|'.$providedPin))) {
                return response()->json(['message' => 'Invalid or missing Vault PIN.'], 403);
            }
            $query->where('is_locked', true);
        } else {
            $query->where('is_locked', false);
        }

        if ($category = trim((string) $request->query('category', ''))) {
            $query->where('category', $category);
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('title', 'like', "%{$search}%")
                    ->orWhere('display_filename', 'like', "%{$search}%");
            });
        }

        if ($type = $request->query('type')) {
            if (in_array($type, ['video', 'audio', 'image'], true)) {
                $query->where('media_type', $type);
            }
        }

        match ($request->query('sort', 'date')) {
            'size' => $query->orderByDesc('file_size_bytes'),
            'title' => $query->orderBy('title'),
            'type' => $query->orderBy('media_type')->orderByDesc('id'),
            default => $query->orderByDesc('id'),
        };

        return response()->json(['data' => $query->limit(100)->get()]);
    }

    public function signedUrl(Request $request, int $id): JsonResponse
    {
        $file = DownloadFile::query()->where('user_id', $request->user()->id)->findOrFail($id);
        $inline = $request->boolean('inline');

        $signed = URL::temporarySignedRoute(
            'api.v1.library.download',
            now()->addMinutes(15),
            ['id' => $file->id, 'inline' => $inline ? 1 : 0],
            absolute: false
        );

        return response()->json(['download_url' => $signed]);
    }

    public function metadata(Request $request, int $id, MediaEngineClient $engine): JsonResponse
    {
        $file = DownloadFile::query()->where('user_id', $request->user()->id)->findOrFail($id);

        try {
            $probe = $engine->probeFile($file->stored_filename);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $streams = collect($probe['streams'] ?? [])->map(fn ($s) => [
            'codec_type' => $s['codec_type'] ?? null,
            'codec_name' => $s['codec_name'] ?? null,
            'width' => $s['width'] ?? null,
            'height' => $s['height'] ?? null,
            'sample_rate' => $s['sample_rate'] ?? null,
            'channels' => $s['channels'] ?? null,
            'bit_rate' => $s['bit_rate'] ?? null,
        ])->values();

        return response()->json([
            'file' => $file,
            'format' => [
                'format_long_name' => $probe['format']['format_long_name'] ?? null,
                'duration' => $probe['format']['duration'] ?? null,
                'bit_rate' => $probe['format']['bit_rate'] ?? null,
            ],
            'streams' => $streams,
        ]);
    }

    public function convert(Request $request, int $id, MediaEngineClient $engine): JsonResponse
    {
        $file = DownloadFile::query()->where('user_id', $request->user()->id)->findOrFail($id);

        $validated = $request->validate([
            'media_type' => ['required', 'in:video,audio'],
            'target_format' => ['required', 'in:mp4,webm,gif,jpg,mp3,m4a,wav,flac,opus'],
            'audio_bitrate_kbps' => ['nullable', 'integer', 'in:128,192,256,320'],
            'target_height' => ['nullable', 'integer', 'in:360,480,720,1080'],
            'compression_crf' => ['nullable', 'integer', 'min:18', 'max:36'],
            'trim_start' => ['nullable', 'string', 'max:20', 'regex:/^(?:\d{1,2}:)?[0-5]?\d:[0-5]?\d(?:\.\d{1,3})?$|^\d+(?:\.\d{1,3})?$/'],
            'trim_end' => ['nullable', 'string', 'max:20', 'regex:/^(?:\d{1,2}:)?[0-5]?\d:[0-5]?\d(?:\.\d{1,3})?$|^\d+(?:\.\d{1,3})?$/'],
        ]);

        if ($validated['media_type'] === 'video' && ! in_array($validated['target_format'], ['mp4', 'webm', 'gif', 'jpg'], true)) {
            return response()->json(['message' => 'Video targets must be mp4, webm, gif, or jpg.'], 422);
        }
        if ($validated['media_type'] === 'audio' && ! in_array($validated['target_format'], ['mp3', 'm4a', 'wav', 'flac', 'opus'], true)) {
            return response()->json(['message' => 'Audio conversion targets must be mp3, m4a, wav, flac, or opus.'], 422);
        }

        $job = DownloadJob::query()->create([
            'uuid' => (string) Str::uuid(),
            'user_id' => $request->user()->id,
            'source_url' => $file->downloadJob?->source_url ?? 'library://'.$file->uuid,
            'provider' => 'ffmpeg_converter',
            'media_type' => $validated['media_type'],
            'target_format' => $validated['target_format'],
            'quality_label' => $validated['media_type'] === 'audio'
                ? (($validated['audio_bitrate_kbps'] ?? 192).' kbps')
                : $file->quality_label,
            'audio_bitrate_kbps' => $validated['audio_bitrate_kbps'] ?? 192,
            'video_resolution' => $validated['target_height'] ?? null,
            'compression_crf' => $validated['compression_crf'] ?? null,
            'trim_start' => $validated['trim_start'] ?? null,
            'trim_end' => $validated['trim_end'] ?? null,
            'title' => "{$file->title} ({$validated['target_format']})",
            'status' => 'converting',
            'progress' => 0,
            'stage_message' => 'Starting FFmpeg conversion...',
            'started_at' => now(),
        ]);

        try {
            $engine->convertFile([
                'job_id' => $job->id,
                'job_uuid' => $job->uuid,
                'source_filename' => $file->stored_filename,
                'media_type' => $validated['media_type'],
                'target_format' => $validated['target_format'],
                'audio_bitrate_kbps' => $validated['audio_bitrate_kbps'] ?? 192,
                'target_height' => $validated['target_height'] ?? null,
                'compression_crf' => $validated['compression_crf'] ?? null,
                'trim_start' => $validated['trim_start'] ?? null,
                'trim_end' => $validated['trim_end'] ?? null,
                'title' => $file->title,
                'author' => $file->author,
                'user_id' => $request->user()->id,
            ]);
        } catch (RuntimeException $e) {
            $job->update(['status' => 'failed', 'error_message' => $e->getMessage()]);
            return response()->json(['message' => $e->getMessage()], 422);
        }

        AuditLogger::log('library.convert', $request->user()->id, $request->user()->email, $request, [
            'source_file_uuid' => $file->uuid,
            'job_uuid' => $job->uuid,
            'target_format' => $validated['target_format'],
        ]);

        return response()->json(['data' => $job], 201);
    }

    public function download(Request $request, int $id): Response
    {
        // The URL is signed without the host, so validate its path and query only.
        if (! $request->hasValidSignature(absolute: false)) {
            return response()->json(['message' => 'Invalid or expired download link.'], 403);
        }

        $file = DownloadFile::query()->findOrFail($id);
        $storageRoot = rtrim((string) config('services.media_engine.storage_path', '/var/www/storage/media'), '/\\');
        $safeStored = basename($file->stored_filename);
        $fullPath = $storageRoot.DIRECTORY_SEPARATOR.$safeStored;

        if (! is_file($fullPath)) {
            return response()->json(['message' => 'Media file no longer exists on storage.'], 404);
        }

        $disposition = $request->boolean('inline') ? 'inline' : 'attachment';

        // Use Nginx X-Accel-Redirect when served behind Nginx so zero bytes pass through PHP memory
        if ($request->server('HTTP_X_ACCEL_ENABLED') === '1' || str_contains((string) $request->server('SERVER_SOFTWARE'), 'nginx')) {
            return response('', 200, [
                'Content-Type' => $file->mime_type,
                'Content-Disposition' => $disposition.'; filename="'.addslashes($file->display_filename).'"',
                'X-Accel-Redirect' => '/internal-media/'.$safeStored,
            ]);
        }

        return new BinaryFileResponse($fullPath, 200, [
            'Content-Type' => $file->mime_type,
        ], true, $disposition);
    }

    public function thumbnail(Request $request, int $id): Response
    {
        $file = DownloadFile::query()->findOrFail($id);
        if (! $file->thumbnail_filename) {
            abort(404);
        }

        $storageRoot = rtrim((string) config('services.media_engine.storage_path', '/var/www/storage/media'), '/\\');
        $fullPath = $storageRoot.DIRECTORY_SEPARATOR.basename($file->thumbnail_filename);
        if (! is_file($fullPath)) {
            abort(404);
        }

        $mime = mime_content_type($fullPath) ?: ($file->mime_type ?: 'image/jpeg');
        return response()->file($fullPath, ['Content-Type' => $mime]);
    }

    public function subtitle(Request $request, int $id): Response
    {
        $file = DownloadFile::query()->where('user_id', $request->user()->id)->findOrFail($id);
        if (! $file->subtitle_filename) {
            abort(404);
        }

        $storageRoot = rtrim((string) config('services.media_engine.storage_path', '/var/www/storage/media'), '/\\');
        $fullPath = $storageRoot.DIRECTORY_SEPARATOR.basename($file->subtitle_filename);
        if (! is_file($fullPath)) {
            abort(404);
        }

        $ext = pathinfo($fullPath, PATHINFO_EXTENSION) ?: 'srt';
        $safeName = pathinfo($file->display_filename, PATHINFO_FILENAME).'.'.$ext;
        return response()->download($fullPath, $safeName, ['Content-Type' => 'text/plain; charset=UTF-8']);
    }

    public function updateTags(Request $request, int $id, MediaEngineClient $engine): JsonResponse
    {
        $file = DownloadFile::query()->where('user_id', $request->user()->id)->findOrFail($id);
        $validated = $request->validate([
            'title' => ['required', 'string', 'min:1', 'max:255'],
            'author' => ['nullable', 'string', 'max:255'],
            'album' => ['nullable', 'string', 'max:255'],
            'category' => ['nullable', 'string', 'max:60'],
        ]);

        try {
            $tagResult = $engine->updateTags([
                'source_filename' => $file->stored_filename,
                'title' => $validated['title'],
                'author' => $validated['author'] ?? '',
                'album' => $validated['album'] ?? '',
            ]);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $safeBase = preg_replace('/[^A-Za-z0-9._ -]+/', '_', $validated['title']) ?: 'media';
        $file->update([
            'title' => $validated['title'],
            'author' => $validated['author'] ?? null,
            'album' => $validated['album'] ?? null,
            'category' => $validated['category'] ?? null,
            'display_filename' => trim($safeBase).'.'.$file->container,
            'file_size_bytes' => (int) ($tagResult['file_size_bytes'] ?? $file->file_size_bytes),
        ]);

        return response()->json(['data' => $file->fresh()]);
    }

    public function toggleLock(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $file = DownloadFile::query()->where('user_id', $user->id)->findOrFail($id);
        $pinHash = $user->settings?->vault_pin_hash;
        if ($file->is_locked && $pinHash) {
            $providedPin = (string) ($request->input('pin') ?? $request->header('X-Vault-Pin', ''));
            if (! hash_equals($pinHash, hash('sha256', config('app.key').'|'.$providedPin))) {
                return response()->json(['message' => 'Valid Vault PIN required to unlock file.'], 403);
            }
        }

        $nextLocked = $request->has('is_locked') ? $request->boolean('is_locked') : ! $file->is_locked;
        $file->update(['is_locked' => $nextLocked]);

        return response()->json(['data' => $file->fresh()]);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $file = DownloadFile::query()->where('user_id', $request->user()->id)->findOrFail($id);
        $storageRoot = rtrim((string) config('services.media_engine.storage_path', '/var/www/storage/media'), '/\\');

        $mainPath = $storageRoot.DIRECTORY_SEPARATOR.basename($file->stored_filename);
        if (is_file($mainPath)) {
            @unlink($mainPath);
        }
        if ($file->thumbnail_filename) {
            $thumbPath = $storageRoot.DIRECTORY_SEPARATOR.basename($file->thumbnail_filename);
            if (is_file($thumbPath)) {
                @unlink($thumbPath);
            }
        }

        $file->delete();
        AuditLogger::log('library.deleted', $request->user()->id, $request->user()->email, $request, [
            'file_uuid' => $file->uuid,
        ]);

        return response()->json(['message' => 'File deleted successfully.']);
    }
}
