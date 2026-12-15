<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Models\User;
use App\Models\UserPreset;
use App\Models\UserSetting;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    private function initializeUserWorkspace(User $user): void
    {
        $userRole = Role::query()->where('name', 'user')->first();
        if ($userRole) {
            $user->roles()->attach($userRole->id);
        }

        UserSetting::query()->create([
            'user_id' => $user->id,
            'language' => 'en',
            'theme' => 'dark',
            'default_video_format' => 'mp4',
            'default_audio_format' => 'mp3',
            'default_audio_bitrate' => 192,
        ]);

        foreach ([
            ['name' => 'Podcast MP3 (128kbps)', 'media_type' => 'audio', 'target_format' => 'mp3', 'audio_bitrate_kbps' => 128],
            ['name' => 'Archive 1080p MP4', 'media_type' => 'video', 'target_format' => 'mp4', 'quality_label' => '1080p Full HD'],
            ['name' => 'Studio Lossless FLAC', 'media_type' => 'audio', 'target_format' => 'flac', 'audio_bitrate_kbps' => 320],
        ] as $preset) {
            UserPreset::query()->create(['user_id' => $user->id, ...$preset]);
        }
    }

    public function guest(Request $request): JsonResponse
    {
        $user = DB::transaction(function (): User {
            $user = User::query()->create([
                'name' => 'Visitor',
                'email' => 'visitor-'.strtolower(Str::random(12)).'@guest.mediadownloader.local',
                'password' => Hash::make(Str::random(32)),
                'is_active' => true,
            ]);
            $this->initializeUserWorkspace($user);
            return $user;
        });

        $token = $user->createToken('visitor-session')->plainTextToken;
        AuditLogger::log('auth.guest', $user->id, $user->email, $request);

        return response()->json([
            'token' => $token,
            'user' => $this->serializeUser($user),
        ], 201);
    }

    public function register(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'string', 'email', 'max:190', 'unique:users,email'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        $user = DB::transaction(function () use ($validated): User {
            $user = User::query()->create([
                'name' => $validated['name'],
                'email' => strtolower($validated['email']),
                'password' => Hash::make($validated['password']),
                'is_active' => true,
            ]);
            $this->initializeUserWorkspace($user);
            return $user;
        });

        $token = $user->createToken('web-session')->plainTextToken;
        AuditLogger::log('auth.register', $user->id, $user->email, $request);

        return response()->json([
            'token' => $token,
            'user' => $this->serializeUser($user),
        ], 201);
    }

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ]);

        $user = User::query()->where('email', strtolower($validated['email']))->first();

        if (! $user || ! Hash::check($validated['password'], $user->password)) {
            AuditLogger::log('auth.login_failed', null, $validated['email'], $request);
            throw ValidationException::withMessages([
                'email' => ['The provided credentials are incorrect.'],
            ]);
        }

        if (! $user->is_active) {
            return response()->json(['message' => 'This account has been deactivated.'], 403);
        }

        $token = $user->createToken('web-session')->plainTextToken;
        AuditLogger::log('auth.login', $user->id, $user->email, $request);

        return response()->json([
            'token' => $token,
            'user' => $this->serializeUser($user),
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $this->serializeUser($request->user()),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        $user?->currentAccessToken()?->delete();
        AuditLogger::log('auth.logout', $user?->id, $user?->email, $request);

        return response()->json(['message' => 'Logged out successfully.']);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'string', 'email', 'max:190', 'unique:users,email,'.$user->id],
        ]);

        $user->update([
            'name' => $validated['name'],
            'email' => strtolower($validated['email']),
        ]);

        AuditLogger::log('auth.profile_updated', $user->id, $user->email, $request);

        return response()->json(['user' => $this->serializeUser($user->fresh())]);
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        if (! Hash::check($validated['current_password'], $user->password)) {
            throw ValidationException::withMessages([
                'current_password' => ['Current password is incorrect.'],
            ]);
        }

        $user->update([
            'password' => Hash::make($validated['password']),
        ]);

        AuditLogger::log('auth.password_updated', $user->id, $user->email, $request);

        return response()->json(['message' => 'Password updated successfully.']);
    }

    private function serializeUser(User $user): array
    {
        $user->loadMissing('roles', 'settings');
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'is_guest' => str_ends_with($user->email, '@guest.mediadownloader.local'),
            'roles' => $user->roles->pluck('name')->values()->all(),
            'permissions' => $user->allPermissionNames(),
            'settings' => $user->settings,
        ];
    }
}
