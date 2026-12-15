<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Jobs\ProcessDownloadJob;
use App\Models\DownloadFile;
use App\Models\DownloadHistory;
use App\Models\DownloadJob;
use App\Models\MediaMetadata;
use App\Models\Playlist;
use App\Models\PlaylistItem;
use App\Models\ProviderConfig;
use App\Models\SystemSetting;
use App\Services\AuditLogger;
use App\Services\MediaEngineClient;
use App\Services\UrlSecurityService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use InvalidArgumentException;

class DownloadController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $jobs = DownloadJob::query()
            ->where('user_id', $request->user()->id)
            ->with('file')
            ->latest('id')
            ->limit(100)
            ->get()
            ->map(fn (DownloadJob $job) => $this->mergeRedisTelemetry($job));

        return response()->json(['data' => $jobs]);
    }

    public function streamToken(Request $request): JsonResponse
    {
        $token = Str::random(40);
        try {
            $client = new \Predis\Client([
                'scheme' => 'tcp',
                'host' => config('database.redis.default.host', 'redis'),
                'port' => (int) config('database.redis.default.port', 6379),
            ]);
            $client->setex("mdp:stream:{$token}", 600, (string) $request->user()->id);
        } catch (\Throwable) {
            return response()->json(['token' => null, 'stream_url' => null], 503);
        }

        return response()->json([
            'token' => $token,
            'stream_url' => "/api/v1/stream/downloads?token={$token}",
        ]);
    }

    public function checkDuplicate(Request $request): JsonResponse
    {
        $rawUrl = trim((string) $request->query('url', ''));
        if ($rawUrl === '') {
            return response()->json(['duplicate' => false, 'matches' => []]);
        }

        $urlHash = hash('sha256', rtrim(strtolower($rawUrl), '/'));
        $matches = DownloadFile::query()
            ->where('user_id', $request->user()->id)
            ->where(function ($q) use ($urlHash, $rawUrl) {
                $q->where('url_hash', $urlHash)
                    ->orWhereHas('downloadJob', fn ($jq) => $jq->where('source_url', $rawUrl));
            })
            ->latest('id')
            ->limit(5)
            ->get();

        return response()->json([
            'duplicate' => $matches->isNotEmpty(),
            'matches' => $matches,
        ]);
    }

    public function store(Request $request, UrlSecurityService $urlSecurity): JsonResponse
    {
        $validated = $request->validate([
            'url' => ['required', 'string', 'url', 'max:2048'],
            'provider' => ['required', 'string', 'max:50'],
            'media_type' => ['required', 'in:video,audio,image'],
            'target_format' => ['required', 'in:mp4,webm,mp3,m4a,wav,flac,opus,jpg,jpeg,png,webp,gif'],
            'quality_label' => ['nullable', 'string', 'max:60'],
            'format_id' => ['nullable', 'string', 'max:80'],
            'audio_bitrate_kbps' => ['nullable', 'integer', 'min:64', 'max:320'],
            'subtitle_lang' => ['nullable', 'string', 'regex:/^[a-zA-Z0-9_-]{2,15}$/'],
            'subtitle_format' => ['nullable', 'in:srt,vtt'],
            'embed_subtitles' => ['nullable', 'boolean'],
            'burn_subtitles' => ['nullable', 'boolean'],
            'video_resolution' => ['nullable', 'integer', 'in:360,480,720,1080,1440,2160'],
            'compression_crf' => ['nullable', 'integer', 'min:16', 'max:36'],
            'trim_start' => ['nullable', 'string', 'max:20', 'regex:/^(?:\d{1,2}:)?[0-5]?\d:[0-5]?\d(?:\.\d{1,3})?$|^\d+(?:\.\d{1,3})?$/'],
            'trim_end' => ['nullable', 'string', 'max:20', 'regex:/^(?:\d{1,2}:)?[0-5]?\d:[0-5]?\d(?:\.\d{1,3})?$|^\d+(?:\.\d{1,3})?$/'],
            'scheduled_at' => ['nullable', 'date'],
            'title' => ['nullable', 'string', 'max:255'],
            'thumbnail_url' => ['nullable', 'string', 'max:2048'],
            'duration_seconds' => ['nullable', 'integer', 'min:0'],
            'author' => ['nullable', 'string', 'max:255'],
        ]);

        try {
            $safeUrl = $urlSecurity->validate($validated['url']);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 403);
        }

        $provider = ProviderConfig::query()->where('name', $validated['provider'])->first();
        if ($provider && ! $provider->is_enabled) {
            return response()->json(['message' => 'This provider is disabled by administrator policy.'], 422);
        }

        $role = $request->user()->roles()->first();
        $quotaMb = (int) ($role?->storage_quota_mb ?? 5120);
        if ($quotaMb > 0) {
            $usedBytes = (int) DownloadFile::query()->where('user_id', $request->user()->id)->sum('file_size_bytes');
            if ($usedBytes >= $quotaMb * 1024 * 1024) {
                return response()->json([
                    'message' => "Storage quota ({$quotaMb} MB) exceeded. Delete old files or upgrade your plan.",
                ], 422);
            }
        }

        $maxConcurrent = (int) SystemSetting::getValue('max_concurrent_downloads', 3);
        $activeCount = DownloadJob::query()
            ->where('user_id', $request->user()->id)
            ->whereIn('status', ['queued', 'analyzing', 'downloading', 'converting', 'scanning'])
            ->count();

        $scheduledAt = ! empty($validated['scheduled_at']) ? Carbon::parse($validated['scheduled_at']) : null;
        $isScheduledFuture = $scheduledAt && $scheduledAt->isFuture();

        if (! $isScheduledFuture && $activeCount >= $maxConcurrent) {
            return response()->json([
                'message' => "Concurrent download limit ({$maxConcurrent}) reached. Wait for an active job to complete or pause one.",
            ], 429);
        }

        $job = DB::transaction(function () use ($validated, $safeUrl, $request, $scheduledAt, $isScheduledFuture): DownloadJob {
            $job = DownloadJob::query()->create([
                'uuid' => (string) Str::uuid(),
                'user_id' => $request->user()->id,
                'source_url' => $safeUrl,
                'provider' => $validated['provider'],
                'media_type' => $validated['media_type'],
                'target_format' => $validated['target_format'],
                'quality_label' => $validated['quality_label'] ?? null,
                'format_id' => $validated['format_id'] ?? null,
                'audio_bitrate_kbps' => $validated['audio_bitrate_kbps'] ?? 192,
                'subtitle_lang' => $validated['subtitle_lang'] ?? null,
                'subtitle_format' => $validated['subtitle_format'] ?? 'srt',
                'embed_subtitles' => (bool) ($validated['embed_subtitles'] ?? false),
                'burn_subtitles' => (bool) ($validated['burn_subtitles'] ?? false),
                'video_resolution' => $validated['video_resolution'] ?? null,
                'compression_crf' => $validated['compression_crf'] ?? null,
                'trim_start' => $validated['trim_start'] ?? null,
                'trim_end' => $validated['trim_end'] ?? null,
                'title' => $validated['title'] ?? null,
                'thumbnail_url' => $validated['thumbnail_url'] ?? null,
                'status' => $isScheduledFuture ? 'scheduled' : 'queued',
                'progress' => 0,
                'stage_message' => $isScheduledFuture
                    ? 'Scheduled for '.$scheduledAt->toDateTimeString()
                    : 'Queued for processing',
                'scheduled_at' => $scheduledAt,
            ]);

            if (! empty($validated['title'])) {
                MediaMetadata::query()->create([
                    'download_job_id' => $job->id,
                    'title' => $validated['title'],
                    'author' => $validated['author'] ?? null,
                    'thumbnail_url' => $validated['thumbnail_url'] ?? null,
                    'duration_seconds' => $validated['duration_seconds'] ?? null,
                ]);
            }

            return $job;
        });

        if ($isScheduledFuture) {
            ProcessDownloadJob::dispatch($job->id)->delay($scheduledAt);
        } else {
            ProcessDownloadJob::dispatch($job->id);
        }

        AuditLogger::log('download.created', $request->user()->id, $request->user()->email, $request, [
            'job_uuid' => $job->uuid,
            'provider' => $job->provider,
            'target_format' => $job->target_format,
        ]);

        return response()->json(['data' => $job], 201);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $job = DownloadJob::query()
            ->where('user_id', $request->user()->id)
            ->with('file')
            ->findOrFail($id);

        return response()->json(['data' => $this->mergeRedisTelemetry($job)]);
    }

    public function pause(Request $request, int $id, MediaEngineClient $engine): JsonResponse
    {
        $job = DownloadJob::query()->where('user_id', $request->user()->id)->findOrFail($id);
        if (! in_array($job->status, ['downloading', 'analyzing'], true)) {
            return response()->json(['message' => 'Only active downloads can be paused.'], 422);
        }

        $engine->pauseDownload($job->uuid);
        $job->update(['status' => 'paused', 'speed_bps' => 0, 'stage_message' => 'Pause requested']);

        return response()->json(['data' => $job]);
    }

    public function resume(Request $request, int $id): JsonResponse
    {
        $job = DownloadJob::query()->where('user_id', $request->user()->id)->findOrFail($id);
        if ($job->status !== 'paused') {
            return response()->json(['message' => 'Only paused downloads can be resumed.'], 422);
        }

        $job->update(['status' => 'queued', 'stage_message' => 'Resuming download...']);
        ProcessDownloadJob::dispatch($job->id);

        return response()->json(['data' => $job]);
    }

    public function retry(Request $request, int $id): JsonResponse
    {
        $job = DownloadJob::query()->where('user_id', $request->user()->id)->findOrFail($id);
        if (in_array($job->status, ['queued', 'analyzing', 'downloading', 'converting', 'scanning'], true)) {
            return response()->json(['data' => $this->mergeRedisTelemetry($job)]);
        }
        if (! in_array($job->status, ['failed', 'cancelled'], true)) {
            return response()->json(['message' => 'Only failed or cancelled downloads can be retried.'], 422);
        }

        $job->update([
            'status' => 'queued',
            'progress' => 0,
            'speed_bps' => 0,
            'eta_seconds' => null,
            'error_message' => null,
            'stage_message' => 'Retrying download...',
        ]);
        ProcessDownloadJob::dispatch($job->id);

        return response()->json(['data' => $job]);
    }

    public function cancel(Request $request, int $id, MediaEngineClient $engine): JsonResponse
    {
        $job = DownloadJob::query()->where('user_id', $request->user()->id)->findOrFail($id);

        if (in_array($job->status, ['scheduled', 'queued', 'analyzing', 'downloading', 'converting', 'scanning', 'paused'], true)) {
            $engine->cancelDownload($job->uuid);
            $job->update([
                'status' => 'cancelled',
                'speed_bps' => 0,
                'stage_message' => 'Cancelled by user',
            ]);
            AuditLogger::log('download.cancelled', $request->user()->id, $request->user()->email, $request, [
                'job_uuid' => $job->uuid,
            ]);
            return response()->json(['data' => $job]);
        }

        $job->delete();
        return response()->json(['message' => 'Download entry removed.']);
    }

    public function internalProgress(Request $request, int $id): JsonResponse
    {
        $payload = $request->all();
        $job = DownloadJob::query()->find($id);
        if (! $job && ! empty($payload['job_uuid'])) {
            $job = DownloadJob::query()->where('uuid', $payload['job_uuid'])->first();
        }
        if (! $job) {
            return response()->json(['message' => 'Job not found.'], 404);
        }

        DB::transaction(function () use ($job, $payload): void {
            $status = (string) ($payload['status'] ?? $job->status);
            $job->update([
                'status' => $status,
                'progress' => (float) ($payload['progress'] ?? $job->progress),
                'downloaded_bytes' => (int) ($payload['downloaded_bytes'] ?? $job->downloaded_bytes),
                'total_bytes' => $payload['total_bytes'] ?? $job->total_bytes,
                'speed_bps' => (float) ($payload['speed_bps'] ?? 0),
                'eta_seconds' => $payload['eta_seconds'] ?? null,
                'stage_message' => $payload['stage_message'] ?? $job->stage_message,
                'error_message' => $payload['error_message'] ?? $job->error_message,
                'completed_at' => $status === 'completed' ? now() : $job->completed_at,
            ]);

            if ($status === 'completed' && is_array($payload['result'] ?? null)) {
                $res = $payload['result'];
                DownloadFile::query()->updateOrCreate(
                    ['download_job_id' => $job->id],
                    [
                        'uuid' => (string) Str::uuid(),
                        'user_id' => $job->user_id,
                        'title' => $res['title'] ?? $job->title ?? 'Downloaded Media',
                        'display_filename' => $res['display_filename'] ?? ($job->uuid.'.'.$job->target_format),
                        'stored_filename' => $res['stored_filename'],
                        'thumbnail_filename' => $res['thumbnail_filename'] ?? null,
                        'subtitle_filename' => $res['subtitle_filename'] ?? null,
                        'subtitle_lang' => $res['subtitle_lang'] ?? null,
                        'media_type' => $job->media_type,
                        'container' => $job->target_format,
                        'mime_type' => $res['mime_type'] ?? 'application/octet-stream',
                        'file_size_bytes' => (int) ($res['file_size_bytes'] ?? 0),
                        'duration_seconds' => $res['duration_seconds'] ?? null,
                        'provider' => $job->provider,
                        'author' => $res['author'] ?? null,
                        'album' => $res['album'] ?? null,
                        'quality_label' => $job->quality_label,
                        'scan_status' => $res['scan_status'] ?? 'clean',
                        'url_hash' => hash('sha256', rtrim(strtolower($job->source_url), '/')),
                    ]
                );

                DownloadHistory::query()->create([
                    'user_id' => $job->user_id,
                    'download_job_id' => $job->id,
                    'provider' => $job->provider,
                    'media_type' => $job->media_type,
                    'target_format' => $job->target_format,
                    'status' => 'completed',
                    'file_size_bytes' => (int) ($res['file_size_bytes'] ?? 0),
                ]);
            }

            if ($status === 'failed') {
                DownloadHistory::query()->create([
                    'user_id' => $job->user_id,
                    'download_job_id' => $job->id,
                    'provider' => $job->provider,
                    'media_type' => $job->media_type,
                    'target_format' => $job->target_format,
                    'status' => 'failed',
                    'file_size_bytes' => 0,
                ]);
            }

            if ($job->playlist_id && in_array($status, ['completed', 'failed', 'cancelled'], true)) {
                PlaylistItem::query()
                    ->where('download_job_id', $job->id)
                    ->update(['status' => $status]);

                $playlist = Playlist::query()->find($job->playlist_id);
                if ($playlist) {
                    $completed = $playlist->items()->where('status', 'completed')->count();
                    $failed = $playlist->items()->where('status', 'failed')->count();
                    $doneCount = $completed + $failed + $playlist->items()->where('status', 'cancelled')->count();
                    $playlist->update([
                        'completed_items' => $completed,
                        'failed_items' => $failed,
                        'status' => $doneCount >= $playlist->total_items
                            ? ($failed > 0 ? 'partial' : 'completed')
                            : 'processing',
                    ]);
                }
            }
        });

        return response()->json(['ok' => true]);
    }

    private function mergeRedisTelemetry(DownloadJob $job): DownloadJob
    {
        if (! in_array($job->status, ['queued', 'analyzing', 'downloading', 'converting', 'scanning'], true)) {
            return $job;
        }
        try {
            $client = new \Predis\Client([
                'scheme' => 'tcp',
                'host' => config('database.redis.default.host', 'redis'),
                'port' => (int) config('database.redis.default.port', 6379),
            ]);
            $raw = $client->get("mdp:job:{$job->uuid}");
            if ($raw) {
                $data = json_decode($raw, true);
                if (is_array($data)) {
                    $job->progress = (float) ($data['progress'] ?? $job->progress);
                    $job->downloaded_bytes = (int) ($data['downloaded_bytes'] ?? $job->downloaded_bytes);
                    $job->total_bytes = $data['total_bytes'] ?? $job->total_bytes;
                    $job->speed_bps = (float) ($data['speed_bps'] ?? $job->speed_bps);
                    $job->eta_seconds = $data['eta_seconds'] ?? $job->eta_seconds;
                    $job->stage_message = $data['stage_message'] ?? $job->stage_message;
                }
            }
        } catch (\Throwable) {
            // Redis fallback silently uses DB columns
        }

        return $job;
    }
}
