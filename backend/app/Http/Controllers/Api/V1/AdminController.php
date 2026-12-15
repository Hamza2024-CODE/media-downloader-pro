<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Jobs\ProcessDownloadJob;
use App\Models\AuditLog;
use App\Models\DownloadJob;
use App\Models\Permission;
use App\Models\ProviderConfig;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\MediaEngineClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use RuntimeException;

class AdminController extends Controller
{
    public function overview(MediaEngineClient $engine): JsonResponse
    {
        $dbUp = false;
        try {
            DB::select('SELECT 1');
            $dbUp = true;
        } catch (\Throwable) {
            $dbUp = false;
        }

        $redisUp = false;
        try {
            $redisUp = (bool) Redis::ping();
        } catch (\Throwable) {
            $redisUp = false;
        }

        $users = User::query()
            ->with('roles')
            ->latest('id')
            ->limit(50)
            ->get()
            ->map(fn (User $u) => [
                'id' => $u->id,
                'name' => $u->name,
                'email' => $u->email,
                'is_active' => $u->is_active,
                'roles' => $u->roles->pluck('name')->values()->all(),
            ]);

        $failedJobs = DownloadJob::query()
            ->where('status', 'failed')
            ->latest('id')
            ->limit(25)
            ->get(['id', 'title', 'provider', 'error_message', 'created_at']);

        $auditLogs = AuditLog::query()
            ->latest('id')
            ->limit(40)
            ->get(['id', 'action', 'actor_email', 'ip_address', 'created_at']);

        return response()->json([
            'health' => [
                'status' => ($dbUp && $redisUp) ? 'healthy' : 'degraded',
                'database' => $dbUp,
                'redis' => $redisUp,
                'media_engine' => $engine->health(),
            ],
            'providers' => ProviderConfig::query()->orderBy('id')->get(),
            'users' => $users,
            'settings' => [
                'max_file_size_mb' => (int) SystemSetting::getValue('max_file_size_mb', 2048),
                'max_concurrent_downloads' => (int) SystemSetting::getValue('max_concurrent_downloads', 3),
                'rate_limit_per_minute' => (int) SystemSetting::getValue('rate_limit_per_minute', 60),
                'default_bandwidth_kbps' => (int) SystemSetting::getValue('default_bandwidth_kbps', 0),
            ],
            'failed_jobs' => $failedJobs,
            'audit_logs' => $auditLogs,
            'roles' => Role::query()->with('permissions')->get()->map(fn (Role $r) => [
                'id' => $r->id,
                'name' => $r->name,
                'display_name' => $r->display_name,
                'storage_quota_mb' => $r->storage_quota_mb,
                'max_speed_kbps' => $r->max_speed_kbps,
                'permissions' => $r->permissions->pluck('name')->values()->all(),
            ]),
            'all_permissions' => Permission::query()->orderBy('id')->get(['id', 'name', 'display_name']),
        ]);
    }

    public function updateProvider(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'is_enabled' => ['required', 'boolean'],
            'max_file_size_mb' => ['nullable', 'integer', 'min:10', 'max:20480'],
        ]);

        $provider = ProviderConfig::query()->findOrFail($id);
        $provider->update($validated);

        AuditLogger::log('admin.provider_updated', $request->user()->id, $request->user()->email, $request, [
            'provider' => $provider->name,
            'is_enabled' => $provider->is_enabled,
        ]);

        return response()->json(['provider' => $provider]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'max_file_size_mb' => ['required', 'integer', 'min:10', 'max:20480'],
            'max_concurrent_downloads' => ['required', 'integer', 'min:1', 'max:20'],
            'rate_limit_per_minute' => ['required', 'integer', 'min:10', 'max:600'],
            'default_bandwidth_kbps' => ['nullable', 'integer', 'min:0', 'max:1048576'],
        ]);

        foreach ($validated as $key => $value) {
            SystemSetting::setValue($key, $value, 'int');
        }

        AuditLogger::log('admin.settings_updated', $request->user()->id, $request->user()->email, $request, $validated);

        return response()->json(['settings' => $validated]);
    }

    public function updateUserRole(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'role' => ['required', 'string', 'exists:roles,name'],
        ]);

        $user = User::query()->findOrFail($id);
        $role = Role::query()->where('name', $validated['role'])->firstOrFail();
        $user->roles()->sync([$role->id]);

        AuditLogger::log('admin.user_role_updated', $request->user()->id, $request->user()->email, $request, [
            'target_user_id' => $user->id,
            'role' => $role->name,
        ]);

        return response()->json(['message' => 'Role updated.']);
    }

    public function toggleUserActive(Request $request, int $id): JsonResponse
    {
        if ($request->user()->id === $id) {
            return response()->json(['message' => 'You cannot deactivate your own administrator account.'], 422);
        }

        $user = User::query()->findOrFail($id);
        $user->update(['is_active' => ! $user->is_active]);

        AuditLogger::log('admin.user_status_toggled', $request->user()->id, $request->user()->email, $request, [
            'target_user_id' => $user->id,
            'is_active' => $user->is_active,
        ]);

        return response()->json(['user' => ['id' => $user->id, 'is_active' => $user->is_active]]);
    }

    public function updateRolePermissions(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'permissions' => ['required', 'array'],
            'permissions.*' => ['string', 'exists:permissions,name'],
            'storage_quota_mb' => ['nullable', 'integer', 'min:0', 'max:10485760'],
            'max_speed_kbps' => ['nullable', 'integer', 'min:0', 'max:1048576'],
        ]);

        $role = Role::query()->findOrFail($id);
        $permIds = Permission::query()->whereIn('name', $validated['permissions'])->pluck('id');
        $role->permissions()->sync($permIds);
        if (array_key_exists('storage_quota_mb', $validated) || array_key_exists('max_speed_kbps', $validated)) {
            $role->update(array_filter([
                'storage_quota_mb' => $validated['storage_quota_mb'] ?? null,
                'max_speed_kbps' => $validated['max_speed_kbps'] ?? null,
            ], fn ($v) => $v !== null));
        }

        AuditLogger::log('admin.role_permissions_updated', $request->user()->id, $request->user()->email, $request, [
            'role' => $role->name,
            'permissions' => $validated['permissions'],
        ]);

        return response()->json(['message' => 'Permissions updated.']);
    }

    public function cleanupStorage(Request $request, MediaEngineClient $engine): JsonResponse
    {
        try {
            $result = $engine->cleanupTempStorage();
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 502);
        }

        AuditLogger::log('admin.storage_cleanup', $request->user()->id, $request->user()->email, $request, $result);

        return response()->json($result);
    }

    public function retryFailedJob(Request $request, int $id): JsonResponse
    {
        $job = DownloadJob::query()->where('status', 'failed')->findOrFail($id);
        $job->update([
            'status' => 'queued',
            'progress' => 0,
            'error_message' => null,
            'stage_message' => 'Retried by administrator',
        ]);
        ProcessDownloadJob::dispatch($job->id);

        return response()->json(['message' => 'Job re-queued.']);
    }

    public function clearFailedJobs(Request $request): JsonResponse
    {
        $count = DownloadJob::query()->where('status', 'failed')->delete();
        AuditLogger::log('admin.failed_jobs_cleared', $request->user()->id, $request->user()->email, $request, [
            'cleared' => $count,
        ]);

        return response()->json(['cleared' => $count]);
    }
}
