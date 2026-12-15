<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DownloadFile;
use App\Models\DownloadHistory;
use App\Models\DownloadJob;
use App\Models\UserSetting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    public function history(Request $request): JsonResponse
    {
        $history = DownloadHistory::query()
            ->where('user_id', $request->user()->id)
            ->latest('id')
            ->limit(100)
            ->get();

        return response()->json(['data' => $history]);
    }

    public function statistics(Request $request): JsonResponse
    {
        $userId = $request->user()->id;

        $totalDownloads = DownloadJob::query()->where('user_id', $userId)->count();
        $activeDownloads = DownloadJob::query()
            ->where('user_id', $userId)
            ->whereIn('status', ['queued', 'analyzing', 'downloading', 'converting', 'scanning'])
            ->count();
        $completedDownloads = DownloadJob::query()->where('user_id', $userId)->where('status', 'completed')->count();
        $failedDownloads = DownloadJob::query()->where('user_id', $userId)->where('status', 'failed')->count();
        $totalStorageBytes = (int) DownloadFile::query()->where('user_id', $userId)->sum('file_size_bytes');

        $providerBreakdown = DownloadJob::query()
            ->where('user_id', $userId)
            ->select('provider', DB::raw('COUNT(*) as count'))
            ->groupBy('provider')
            ->orderByDesc('count')
            ->get();

        $recentMedia = DownloadFile::query()
            ->where('user_id', $userId)
            ->latest('id')
            ->limit(6)
            ->get();

        $role = $request->user()->roles()->first();
        $quotaMb = (int) ($role?->storage_quota_mb ?? 5120);

        return response()->json([
            'total_downloads' => $totalDownloads,
            'active_downloads' => $activeDownloads,
            'completed_downloads' => $completedDownloads,
            'failed_downloads' => $failedDownloads,
            'total_storage_bytes' => $totalStorageBytes,
            'storage_quota_bytes' => $quotaMb * 1024 * 1024,
            'max_speed_kbps' => (int) ($role?->max_speed_kbps ?? 0),
            'provider_breakdown' => $providerBreakdown,
            'recent_media' => $recentMedia,
        ]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'language' => ['required', 'in:en,fr,ar'],
            'theme' => ['required', 'in:dark,light'],
            'default_video_format' => ['required', 'in:mp4,webm'],
            'default_audio_format' => ['required', 'in:mp3,m4a,wav,flac,opus'],
            'default_audio_bitrate' => ['required', 'integer', 'in:128,192,256,320'],
            'wifi_only_downloads' => ['nullable', 'boolean'],
        ]);

        $settings = UserSetting::query()->updateOrCreate(
            ['user_id' => $request->user()->id],
            [
                ...$validated,
                'wifi_only_downloads' => (bool) ($validated['wifi_only_downloads'] ?? false),
            ]
        );

        return response()->json(['settings' => $settings]);
    }

    public function setVaultPin(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'pin' => ['required', 'string', 'regex:/^\d{4,8}$/'],
            'current_pin' => ['nullable', 'string'],
        ]);

        $settings = UserSetting::query()->firstOrCreate(['user_id' => $request->user()->id]);
        if ($settings->vault_pin_hash) {
            $currHash = hash('sha256', config('app.key').'|'.($validated['current_pin'] ?? ''));
            if (! hash_equals($settings->vault_pin_hash, $currHash)) {
                return response()->json(['message' => 'Current Vault PIN is incorrect.'], 403);
            }
        }

        $settings->update([
            'vault_pin_hash' => hash('sha256', config('app.key').'|'.$validated['pin']),
        ]);

        return response()->json(['has_vault_pin' => true, 'settings' => $settings->fresh()]);
    }

    public function verifyVaultPin(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'pin' => ['required', 'string'],
        ]);
        $settings = $request->user()->settings;
        if (! $settings || ! $settings->vault_pin_hash) {
            return response()->json(['valid' => true, 'has_vault_pin' => false]);
        }
        $candidate = hash('sha256', config('app.key').'|'.$validated['pin']);
        if (! hash_equals($settings->vault_pin_hash, $candidate)) {
            return response()->json(['valid' => false, 'message' => 'Incorrect Vault PIN.'], 403);
        }

        return response()->json(['valid' => true, 'has_vault_pin' => true]);
    }

    public function clearVaultPin(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_pin' => ['required', 'string'],
        ]);
        $settings = $request->user()->settings;
        if ($settings && $settings->vault_pin_hash) {
            $currHash = hash('sha256', config('app.key').'|'.$validated['current_pin']);
            if (! hash_equals($settings->vault_pin_hash, $currHash)) {
                return response()->json(['message' => 'Current Vault PIN is incorrect.'], 403);
            }
            $settings->update(['vault_pin_hash' => null]);
        }

        return response()->json(['has_vault_pin' => false]);
    }
}
