<?php

namespace Tests\Feature;

use App\Jobs\ProcessDownloadJob;
use App\Models\DownloadFile;
use App\Models\User;
use App\Services\UrlSecurityService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class ApiSecurityAndWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
    }

    public function test_user_can_register_login_and_fetch_profile(): void
    {
        $register = $this->postJson('/api/v1/auth/register', [
            'name' => 'Alice Tester',
            'email' => 'alice@example.com',
            'password' => 'SecurePass123!',
            'password_confirmation' => 'SecurePass123!',
        ]);

        $register->assertStatus(201)->assertJsonStructure(['token', 'user' => ['id', 'email', 'roles']]);

        $token = $register->json('token');
        $me = $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/v1/auth/me');

        $me->assertOk()->assertJsonPath('user.email', 'alice@example.com');
    }

    public function test_ssrf_urls_are_blocked_by_analyze_and_download_endpoints(): void
    {
        $user = User::query()->where('email', 'user@mediadownloader.local')->firstOrFail();

        foreach ([
            'http://127.0.0.1/secret.mp4',
            'http://localhost:8080/internal.mp4',
            'http://169.254.169.254/latest/meta-data/',
            'http://10.0.0.5/media.mp3',
        ] as $blockedUrl) {
            $this->actingAs($user, 'sanctum')
                ->postJson('/api/v1/media/analyze', ['url' => $blockedUrl])
                ->assertStatus(403);

            $this->actingAs($user, 'sanctum')
                ->postJson('/api/v1/downloads', [
                    'url' => $blockedUrl,
                    'provider' => 'direct_http',
                    'media_type' => 'video',
                    'target_format' => 'mp4',
                ])
                ->assertStatus(403);
        }
    }

    public function test_creating_download_dispatches_queue_job_and_updates_via_internal_callback(): void
    {
        Queue::fake();
        $this->mock(UrlSecurityService::class, function ($mock): void {
            $mock->shouldReceive('validate')
                ->once()
                ->with('https://cdn.example.com/sample-video.mp4')
                ->andReturn('https://cdn.example.com/sample-video.mp4');
        });
        $user = User::query()->where('email', 'user@mediadownloader.local')->firstOrFail();

        $create = $this->actingAs($user, 'sanctum')
            ->postJson('/api/v1/downloads', [
                'url' => 'https://cdn.example.com/sample-video.mp4',
                'provider' => 'direct_http',
                'media_type' => 'video',
                'target_format' => 'mp4',
                'quality_label' => '720p HD',
                'title' => 'Sample Authorized Video',
            ]);

        $create->assertStatus(201);
        $jobId = $create->json('data.id');
        $jobUuid = $create->json('data.uuid');

        Queue::assertPushed(ProcessDownloadJob::class);

        // Unauthorized internal callback is rejected
        $this->postJson("/api/v1/internal/jobs/{$jobId}/progress", [
            'status' => 'completed',
        ])->assertStatus(401);

        // Authorized internal callback creates library record
        $token = (string) config('services.media_engine.token');
        $this->withHeader('X-Internal-Token', $token)
            ->postJson("/api/v1/internal/jobs/{$jobId}/progress", [
                'job_uuid' => $jobUuid,
                'status' => 'completed',
                'progress' => 100,
                'downloaded_bytes' => 1048576,
                'total_bytes' => 1048576,
                'result' => [
                    'stored_filename' => "{$jobUuid}.mp4",
                    'display_filename' => 'Sample Authorized Video.mp4',
                    'mime_type' => 'video/mp4',
                    'file_size_bytes' => 1048576,
                    'duration_seconds' => 30,
                    'title' => 'Sample Authorized Video',
                ],
            ])
            ->assertOk();

        $this->assertDatabaseHas('download_files', [
            'download_job_id' => $jobId,
            'title' => 'Sample Authorized Video',
        ]);

        // Ensure stored_filename is hidden in library API response
        $lib = $this->actingAs($user, 'sanctum')->getJson('/api/v1/library');
        $lib->assertOk()->assertJsonCount(1, 'data');
        $this->assertArrayNotHasKey('stored_filename', $lib->json('data.0'));
    }

    public function test_rbac_blocks_standard_user_from_admin_overview(): void
    {
        $user = User::query()->where('email', 'user@mediadownloader.local')->firstOrFail();
        $admin = User::query()->where('email', 'admin@mediadownloader.local')->firstOrFail();

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/admin/overview')->assertStatus(403);
        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/overview')
            ->assertOk()
            ->assertJsonStructure(['health', 'providers', 'users', 'settings', 'roles', 'all_permissions', 'audit_logs']);
    }

    public function test_providers_matrix_history_and_admin_user_toggle_work(): void
    {
        $user = User::query()->where('email', 'user@mediadownloader.local')->firstOrFail();
        $admin = User::query()->where('email', 'admin@mediadownloader.local')->firstOrFail();

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/media/providers')
            ->assertOk()
            ->assertJsonCount(7, 'data');

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/history')
            ->assertOk()
            ->assertJsonStructure(['data']);

        $this->actingAs($admin, 'sanctum')->putJson("/api/v1/admin/users/{$user->id}/toggle-active")
            ->assertOk()
            ->assertJsonPath('user.is_active', false);

        $this->actingAs($admin, 'sanctum')->putJson("/api/v1/admin/users/{$admin->id}/toggle-active")
            ->assertStatus(422);
    }

    public function test_presets_scheduled_downloads_and_quotas_work(): void
    {
        $this->mock(UrlSecurityService::class, function ($mock): void {
            $mock->shouldReceive('validate')
                ->andReturn('https://cdn.example.com/sample-video.mp4');
        });
        $user = User::query()->where('email', 'user@mediadownloader.local')->firstOrFail();

        // Create & list custom preset
        $createPreset = $this->actingAs($user, 'sanctum')->postJson('/api/v1/presets', [
            'name' => 'Quick Voice Note',
            'media_type' => 'audio',
            'target_format' => 'opus',
            'audio_bitrate_kbps' => 128,
        ]);
        $createPreset->assertStatus(201);
        $presetId = $createPreset->json('data.id');

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/presets')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Quick Voice Note']);

        $this->actingAs($user, 'sanctum')->deleteJson("/api/v1/presets/{$presetId}")
            ->assertOk();

        // Scheduled download for future
        Queue::fake();
        $scheduled = $this->actingAs($user, 'sanctum')->postJson('/api/v1/downloads', [
            'url' => 'https://cdn.example.com/sample-video.mp4',
            'provider' => 'direct_http',
            'media_type' => 'video',
            'target_format' => 'mp4',
            'trim_start' => '00:05',
            'trim_end' => '00:25',
            'scheduled_at' => now()->addHour()->toIso8601String(),
        ]);
        $scheduled->assertStatus(201)->assertJsonPath('data.status', 'scheduled');
        Queue::assertPushed(ProcessDownloadJob::class);
    }

    public function test_open_visitor_guest_session_allows_app_access_without_admin_privileges(): void
    {
        $guestRes = $this->postJson('/api/v1/auth/guest');
        $guestRes->assertStatus(201)
            ->assertJsonPath('user.is_guest', true);

        $token = $guestRes->json('token');
        $this->assertNotEmpty($token);

        $this->withToken($token)->getJson('/api/v1/downloads')->assertOk();
        $this->withToken($token)->getJson('/api/v1/presets')->assertOk();
        $this->withToken($token)->getJson('/api/v1/admin/overview')->assertStatus(403);
    }
}
