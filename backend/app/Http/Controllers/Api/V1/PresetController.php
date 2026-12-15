<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\UserPreset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PresetController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $presets = UserPreset::query()
            ->where('user_id', $request->user()->id)
            ->orderBy('id')
            ->get();

        return response()->json(['data' => $presets]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'media_type' => ['required', 'in:video,audio'],
            'target_format' => ['required', 'in:mp4,webm,mp3,m4a,wav,flac,opus'],
            'quality_label' => ['nullable', 'string', 'max:60'],
            'audio_bitrate_kbps' => ['nullable', 'integer', 'in:128,192,256,320'],
            'subtitle_lang' => ['nullable', 'string', 'max:20'],
        ]);

        $preset = UserPreset::query()->create([
            'user_id' => $request->user()->id,
            ...$validated,
        ]);

        return response()->json(['data' => $preset], 201);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $preset = UserPreset::query()->where('user_id', $request->user()->id)->findOrFail($id);
        $preset->delete();

        return response()->json(['message' => 'Preset deleted.']);
    }
}
