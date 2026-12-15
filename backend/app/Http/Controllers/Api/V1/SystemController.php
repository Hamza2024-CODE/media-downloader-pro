<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\MediaEngineClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;

class SystemController extends Controller
{
    public function health(MediaEngineClient $engine): JsonResponse
    {
        $dbOk = false;
        try {
            DB::select('SELECT 1');
            $dbOk = true;
        } catch (\Throwable) {
            $dbOk = false;
        }

        $redisOk = false;
        try {
            $redisOk = (bool) Redis::ping();
        } catch (\Throwable) {
            $redisOk = false;
        }

        $engineHealth = $engine->health();
        $allOk = $dbOk && $redisOk && ($engineHealth['status'] ?? null) === 'healthy';

        return response()->json([
            'status' => $allOk ? 'healthy' : 'degraded',
            'services' => [
                'database' => $dbOk,
                'redis' => $redisOk,
                'media_engine' => $engineHealth,
            ],
            'timestamp' => now()->toIso8601String(),
        ], $dbOk ? 200 : 503);
    }
}
