<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\ProviderConfig;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\User;
use App\Models\UserPreset;
use App\Models\UserSetting;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $permissions = [
            ['name' => 'downloads.create', 'display_name' => 'Create Downloads'],
            ['name' => 'downloads.manage', 'display_name' => 'Manage Own Downloads'],
            ['name' => 'playlists.create', 'display_name' => 'Create Playlist Batches'],
            ['name' => 'library.manage', 'display_name' => 'Manage Media Library'],
            ['name' => 'admin.access', 'display_name' => 'Access Administration Panel'],
        ];

        $permModels = [];
        foreach ($permissions as $perm) {
            $permModels[$perm['name']] = Permission::query()->firstOrCreate(
                ['name' => $perm['name']],
                ['display_name' => $perm['display_name']]
            );
        }

        $adminRole = Role::query()->firstOrCreate(
            ['name' => 'admin'],
            [
                'display_name' => 'Administrator',
                'description' => 'Full platform administration',
                'storage_quota_mb' => 102400,
                'max_speed_kbps' => 0,
            ]
        );
        $proRole = Role::query()->firstOrCreate(
            ['name' => 'pro'],
            [
                'display_name' => 'Pro User',
                'description' => 'Standard user with playlist batch support',
                'storage_quota_mb' => 25600,
                'max_speed_kbps' => 0,
            ]
        );
        $userRole = Role::query()->firstOrCreate(
            ['name' => 'user'],
            [
                'display_name' => 'Standard User',
                'description' => 'Standard downloader access',
                'storage_quota_mb' => 5120,
                'max_speed_kbps' => 0,
            ]
        );

        $adminRole->permissions()->sync(collect($permModels)->pluck('id'));
        $proRole->permissions()->sync([
            $permModels['downloads.create']->id,
            $permModels['downloads.manage']->id,
            $permModels['playlists.create']->id,
            $permModels['library.manage']->id,
        ]);
        $userRole->permissions()->sync([
            $permModels['downloads.create']->id,
            $permModels['downloads.manage']->id,
            $permModels['playlists.create']->id,
            $permModels['library.manage']->id,
        ]);

        $admin = User::query()->firstOrCreate(
            ['email' => 'admin@mediadownloader.local'],
            [
                'name' => 'Platform Administrator',
                'password' => Hash::make('Admin@12345!'),
                'is_active' => true,
            ]
        );
        $admin->roles()->sync([$adminRole->id]);
        UserSetting::query()->firstOrCreate(['user_id' => $admin->id]);

        $demoUser = User::query()->firstOrCreate(
            ['email' => 'user@mediadownloader.local'],
            [
                'name' => 'Demo Creator',
                'password' => Hash::make('User@12345!'),
                'is_active' => true,
            ]
        );
        $demoUser->roles()->sync([$userRole->id]);
        UserSetting::query()->firstOrCreate(['user_id' => $demoUser->id]);

        foreach (User::all() as $seedUser) {
            if ($seedUser->presets()->count() === 0) {
                UserPreset::query()->firstOrCreate(
                    ['user_id' => $seedUser->id, 'name' => 'Podcast MP3 (128kbps)'],
                    ['media_type' => 'audio', 'target_format' => 'mp3', 'audio_bitrate_kbps' => 128]
                );
                UserPreset::query()->firstOrCreate(
                    ['user_id' => $seedUser->id, 'name' => 'Archive 1080p MP4'],
                    ['media_type' => 'video', 'target_format' => 'mp4', 'quality_label' => '1080p Full HD']
                );
                UserPreset::query()->firstOrCreate(
                    ['user_id' => $seedUser->id, 'name' => 'Studio Lossless FLAC'],
                    ['media_type' => 'audio', 'target_format' => 'flac', 'audio_bitrate_kbps' => 320]
                );
            }
        }

        $providers = [
            ['name' => 'direct_http', 'display_name' => 'Direct HTTP/HTTPS Media', 'supports_playlists' => false, 'supports_pause_resume' => true],
            ['name' => 'youtube', 'display_name' => 'YouTube', 'supports_playlists' => true, 'supports_pause_resume' => true],
            ['name' => 'vimeo', 'display_name' => 'Vimeo', 'supports_playlists' => true, 'supports_pause_resume' => true],
            ['name' => 'soundcloud', 'display_name' => 'SoundCloud', 'supports_playlists' => true, 'supports_pause_resume' => true],
            ['name' => 'tiktok', 'display_name' => 'TikTok', 'supports_playlists' => false, 'supports_pause_resume' => true],
            ['name' => 'instagram', 'display_name' => 'Instagram', 'supports_playlists' => false, 'supports_pause_resume' => true],
            ['name' => 'facebook', 'display_name' => 'Facebook', 'supports_playlists' => false, 'supports_pause_resume' => true],
        ];

        foreach ($providers as $p) {
            ProviderConfig::query()->firstOrCreate(
                ['name' => $p['name']],
                [
                    'display_name' => $p['display_name'],
                    'is_enabled' => true,
                    'supports_video' => true,
                    'supports_audio' => true,
                    'supports_playlists' => $p['supports_playlists'],
                    'supports_pause_resume' => $p['supports_pause_resume'],
                    'max_file_size_mb' => 2048,
                ]
            );
        }

        SystemSetting::setValue('max_file_size_mb', 2048, 'int');
        SystemSetting::setValue('max_concurrent_downloads', 3, 'int');
        SystemSetting::setValue('rate_limit_per_minute', 60, 'int');
        SystemSetting::setValue('default_bandwidth_kbps', 0, 'int');
    }
}
