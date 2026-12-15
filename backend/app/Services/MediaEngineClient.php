<?php

namespace App\Services;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class MediaEngineClient
{
    private function client(int $timeout = 30): PendingRequest
    {
        return Http::baseUrl((string) config('services.media_engine.url'))
            ->timeout($timeout)
            ->withHeaders([
                'X-Internal-Token' => (string) config('services.media_engine.token'),
                'Accept' => 'application/json',
            ]);
    }

    public function analyze(string $url, array $providerConfigs = []): array
    {
        $response = $this->client(45)->post('/internal/analyze', [
            'url' => $url,
            'provider_configs' => $providerConfigs,
        ]);

        if ($response->failed()) {
            $detail = $response->json('detail') ?? 'Media analysis failed.';
            throw new RuntimeException((string) $detail, $response->status());
        }

        return $response->json();
    }

    public function startDownload(array $payload): array
    {
        $response = $this->client(20)->post('/internal/downloads/start', $payload);

        if ($response->failed()) {
            $detail = $response->json('detail') ?? 'Failed to dispatch download to media engine.';
            throw new RuntimeException((string) $detail, $response->status());
        }

        return $response->json();
    }

    public function pauseDownload(string $jobUuid): array
    {
        $response = $this->client(10)->post("/internal/downloads/{$jobUuid}/pause");
        return $response->json() ?? ['status' => 'pausing'];
    }

    public function cancelDownload(string $jobUuid): array
    {
        $response = $this->client(10)->post("/internal/downloads/{$jobUuid}/cancel");
        return $response->json() ?? ['status' => 'cancelled'];
    }

    public function health(): ?array
    {
        try {
            $response = $this->client(5)->get('/health');
            return $response->successful() ? $response->json() : null;
        } catch (\Throwable) {
            return null;
        }
    }

    public function convertFile(array $payload): array
    {
        $response = $this->client(20)->post('/internal/convert', $payload);
        if ($response->failed()) {
            $detail = $response->json('detail') ?? 'Failed to start media conversion.';
            throw new RuntimeException((string) $detail, $response->status());
        }
        return $response->json();
    }

    public function probeFile(string $filename): array
    {
        $response = $this->client(15)->get('/internal/probe', ['filename' => $filename]);
        if ($response->failed()) {
            $detail = $response->json('detail') ?? 'Failed to inspect media metadata.';
            throw new RuntimeException((string) $detail, $response->status());
        }
        return $response->json();
    }

    public function cleanupTempStorage(): array
    {
        $response = $this->client(15)->post('/internal/storage/cleanup');
        if ($response->failed()) {
            throw new RuntimeException('Failed to clean temporary storage.', $response->status());
        }
        return $response->json();
    }

    public function updateTags(array $payload): array
    {
        $response = $this->client(30)->post('/internal/tags', $payload);
        if ($response->failed()) {
            $detail = $response->json('detail') ?? 'Failed to write media tags.';
            throw new RuntimeException((string) $detail, $response->status());
        }
        return $response->json();
    }
}
