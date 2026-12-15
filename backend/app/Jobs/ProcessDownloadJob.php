<?php

namespace App\Jobs;

use App\Models\DownloadJob;
use App\Models\ProviderConfig;
use App\Models\SystemSetting;
use App\Services\MediaEngineClient;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

class ProcessDownloadJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 120;

    public function __construct(public readonly int $downloadJobId)
    {
    }

    public function handle(MediaEngineClient $engine): void
    {
        $job = DownloadJob::query()->find($this->downloadJobId);
        if (! $job || in_array($job->status, ['cancelled', 'completed'], true)) {
            return;
        }

        $job->update([
            'status' => 'analyzing',
            'started_at' => $job->started_at ?? now(),
            'stage_message' => 'Dispatching to media processing engine...',
        ]);

        $providerConfigs = ProviderConfig::query()
            ->get()
            ->keyBy('name')
            ->map(fn ($p) => [
                'is_enabled' => $p->is_enabled,
                'max_file_size_mb' => $p->max_file_size_mb,
            ])
            ->toArray();

        $maxSizeMb = (int) SystemSetting::getValue('max_file_size_mb', 2048);
        $defaultBw = (int) SystemSetting::getValue('default_bandwidth_kbps', 0);
        $roleSpeed = (int) ($job->user?->roles()->value('max_speed_kbps') ?? 0);
        $rateLimitKbps = $roleSpeed > 0 ? $roleSpeed : $defaultBw;

        $engine->startDownload([
            'job_id' => $job->id,
            'job_uuid' => $job->uuid,
            'url' => $job->source_url,
            'provider' => $job->provider,
            'media_type' => $job->media_type,
            'target_format' => $job->target_format,
            'quality_label' => $job->quality_label,
            'format_id' => $job->format_id,
            'audio_bitrate_kbps' => $job->audio_bitrate_kbps ?? 192,
            'subtitle_lang' => $job->subtitle_lang,
            'subtitle_format' => $job->subtitle_format ?? 'srt',
            'embed_subtitles' => (bool) $job->embed_subtitles,
            'burn_subtitles' => (bool) $job->burn_subtitles,
            'video_resolution' => $job->video_resolution,
            'compression_crf' => $job->compression_crf,
            'trim_start' => $job->trim_start,
            'trim_end' => $job->trim_end,
            'rate_limit_kbps' => $rateLimitKbps,
            'max_file_size_mb' => $maxSizeMb,
            'user_id' => $job->user_id,
            'provider_configs' => $providerConfigs,
        ]);
    }

    public function failed(Throwable $exception): void
    {
        $job = DownloadJob::query()->find($this->downloadJobId);
        if ($job) {
            $job->update([
                'status' => 'failed',
                'error_message' => $exception->getMessage(),
                'stage_message' => 'Failed',
            ]);
        }
    }
}
