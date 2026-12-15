<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ProviderConfig;
use App\Services\AuditLogger;
use App\Services\MediaEngineClient;
use App\Services\UrlSecurityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;
use RuntimeException;

class MediaController extends Controller
{
    public function providers(): JsonResponse
    {
        $providers = ProviderConfig::query()
            ->orderBy('id')
            ->get([
                'name',
                'display_name',
                'is_enabled',
                'supports_video',
                'supports_audio',
                'supports_playlists',
                'supports_pause_resume',
                'max_file_size_mb',
            ]);

        return response()->json(['data' => $providers]);
    }

    public function analyze(
        Request $request,
        UrlSecurityService $urlSecurity,
        MediaEngineClient $engine,
    ): JsonResponse {
        $validated = $request->validate([
            'url' => ['required', 'string', 'url', 'max:2048'],
        ]);

        try {
            $safeUrl = $urlSecurity->validate($validated['url']);
        } catch (InvalidArgumentException $e) {
            AuditLogger::log('media.ssrf_blocked', $request->user()?->id, $request->user()?->email, $request, [
                'url' => $validated['url'],
                'reason' => $e->getMessage(),
            ]);
            return response()->json(['message' => $e->getMessage()], 403);
        }

        $providerConfigs = ProviderConfig::query()
            ->get()
            ->keyBy('name')
            ->map(fn ($p) => [
                'is_enabled' => $p->is_enabled,
                'max_file_size_mb' => $p->max_file_size_mb,
            ])
            ->toArray();

        try {
            $analysis = $engine->analyze($safeUrl, $providerConfigs);
            AuditLogger::log('media.analyze', $request->user()?->id, $request->user()?->email, $request, [
                'provider' => $analysis['provider'] ?? 'unknown',
            ]);
            return response()->json($analysis);
        } catch (RuntimeException $e) {
            $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? $e->getCode() : 422;
            return response()->json(['message' => $e->getMessage()], $code);
        }
    }
}
