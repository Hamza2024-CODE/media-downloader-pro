<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Jobs\ProcessDownloadJob;
use App\Models\DownloadJob;
use App\Models\Playlist;
use App\Models\PlaylistItem;
use App\Services\UrlSecurityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;
use ZipArchive;

class PlaylistController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $playlists = Playlist::query()
            ->where('user_id', $request->user()->id)
            ->with('items')
            ->latest('id')
            ->limit(30)
            ->get();

        return response()->json(['data' => $playlists]);
    }

    public function batch(Request $request, UrlSecurityService $urlSecurity): JsonResponse
    {
        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'provider' => ['required', 'string', 'max:50'],
            'source_url' => ['required', 'string', 'url', 'max:2048'],
            'media_type' => ['required', 'in:video,audio'],
            'target_format' => ['required', 'in:mp4,webm,mp3,m4a,wav,flac,opus'],
            'quality_label' => ['nullable', 'string', 'max:60'],
            'audio_bitrate_kbps' => ['nullable', 'integer', 'min:64', 'max:320'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.title' => ['required', 'string', 'max:255'],
            'items.*.url' => ['required', 'string', 'url', 'max:2048'],
            'items.*.position' => ['nullable', 'integer', 'min:1'],
            'items.*.external_id' => ['nullable', 'string', 'max:120'],
            'items.*.duration_seconds' => ['nullable', 'integer', 'min:0'],
        ]);

        try {
            $safePlaylistUrl = $urlSecurity->validate($validated['source_url']);
            foreach ($validated['items'] as $item) {
                $urlSecurity->validate($item['url']);
            }
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 403);
        }

        $result = DB::transaction(function () use ($validated, $safePlaylistUrl, $request): array {
            $playlist = Playlist::query()->create([
                'uuid' => (string) Str::uuid(),
                'user_id' => $request->user()->id,
                'title' => $validated['title'],
                'provider' => $validated['provider'],
                'source_url' => $safePlaylistUrl,
                'total_items' => count($validated['items']),
                'status' => 'processing',
            ]);

            $jobIds = [];
            foreach ($validated['items'] as $idx => $item) {
                $job = DownloadJob::query()->create([
                    'uuid' => (string) Str::uuid(),
                    'user_id' => $request->user()->id,
                    'playlist_id' => $playlist->id,
                    'source_url' => $item['url'],
                    'provider' => $validated['provider'],
                    'media_type' => $validated['media_type'],
                    'target_format' => $validated['target_format'],
                    'quality_label' => $validated['quality_label'] ?? null,
                    'audio_bitrate_kbps' => $validated['audio_bitrate_kbps'] ?? 192,
                    'title' => $item['title'],
                    'status' => 'queued',
                    'progress' => 0,
                    'stage_message' => 'Queued in playlist batch',
                ]);

                PlaylistItem::query()->create([
                    'playlist_id' => $playlist->id,
                    'download_job_id' => $job->id,
                    'position' => $item['position'] ?? ($idx + 1),
                    'external_id' => $item['external_id'] ?? null,
                    'title' => $item['title'],
                    'source_url' => $item['url'],
                    'duration_seconds' => $item['duration_seconds'] ?? null,
                    'status' => 'queued',
                ]);

                $jobIds[] = $job->id;
            }

            return ['playlist' => $playlist, 'job_ids' => $jobIds];
        });

        foreach ($result['job_ids'] as $jobId) {
            ProcessDownloadJob::dispatch($jobId);
        }

        return response()->json(['data' => $result['playlist']->load('items')], 201);
    }

    public function retryFailed(Request $request, int $id): JsonResponse
    {
        $playlist = Playlist::query()
            ->where('user_id', $request->user()->id)
            ->with('items.downloadJob')
            ->findOrFail($id);

        $requeued = 0;
        foreach ($playlist->items as $item) {
            if ($item->status === 'failed' && $item->downloadJob) {
                $item->downloadJob->update([
                    'status' => 'queued',
                    'progress' => 0,
                    'error_message' => null,
                    'stage_message' => 'Retrying failed playlist item...',
                ]);
                $item->update(['status' => 'queued']);
                ProcessDownloadJob::dispatch($item->downloadJob->id);
                $requeued++;
            }
        }

        if ($requeued > 0) {
            $playlist->update(['status' => 'processing', 'failed_items' => 0]);
        }

        return response()->json(['requeued' => $requeued, 'data' => $playlist->fresh('items')]);
    }

    public function zipUrl(Request $request, int $id): JsonResponse
    {
        $playlist = Playlist::query()->where('user_id', $request->user()->id)->findOrFail($id);
        $signed = URL::temporarySignedRoute(
            'api.v1.playlists.zip',
            now()->addMinutes(15),
            ['id' => $playlist->id],
            absolute: false
        );

        return response()->json(['download_url' => $signed]);
    }

    public function downloadZip(Request $request, int $id): Response
    {
        if (! $request->hasValidSignature(absolute: false)) {
            return response()->json(['message' => 'Invalid or expired ZIP download link.'], 403);
        }

        $playlist = Playlist::query()->with('items.downloadJob.file')->findOrFail($id);
        $mediaRoot = rtrim((string) config('services.media_engine.storage_path', '/var/www/storage/media'), '/\\');
        $tempRoot = rtrim((string) config('services.media_engine.temp_path', '/var/www/storage/temp'), '/\\');
        if (! is_dir($tempRoot)) {
            mkdir($tempRoot, 0775, true);
        }

        $zipPath = $tempRoot.DIRECTORY_SEPARATOR.'playlist_'.$playlist->uuid.'_'.Str::random(6).'.zip';
        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            return response()->json(['message' => 'Unable to create ZIP archive.'], 500);
        }

        $added = 0;
        foreach ($playlist->items as $item) {
            $file = $item->downloadJob?->file;
            if (! $file) {
                continue;
            }
            $diskPath = $mediaRoot.DIRECTORY_SEPARATOR.basename($file->stored_filename);
            if (is_file($diskPath)) {
                $entryName = sprintf('%02d_%s', $item->position, basename($file->display_filename));
                $zip->addFile($diskPath, $entryName);
                $added++;
            }
        }
        $zip->close();

        if ($added === 0) {
            @unlink($zipPath);
            return response()->json(['message' => 'No completed media files available in this playlist yet.'], 404);
        }

        $safeTitle = preg_replace('/[^a-zA-Z0-9_-]+/', '_', $playlist->title) ?: 'playlist';
        return (new BinaryFileResponse($zipPath, 200, [
            'Content-Type' => 'application/zip',
        ], true, 'attachment'))
            ->setContentDisposition('attachment', "{$safeTitle}.zip")
            ->deleteFileAfterSend(true);
    }
}
