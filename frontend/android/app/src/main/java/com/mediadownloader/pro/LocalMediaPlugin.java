package com.mediadownloader.pro;

import android.Manifest;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.mapper.VideoFormat;
import com.yausername.youtubedl_android.mapper.VideoInfo;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import kotlin.Unit;

@CapacitorPlugin(
    name = "LocalMedia",
    permissions = {
        @Permission(
            alias = "media",
            strings = {
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_MEDIA_VIDEO
            }
        ),
        @Permission(
            alias = "legacyStorage",
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
        ),
        @Permission(
            alias = "notifications",
            strings = {
                Manifest.permission.POST_NOTIFICATIONS
            }
        )
    }
)
public class LocalMediaPlugin extends Plugin {

    private static final Set<String> BLOCKED_HOSTS = new HashSet<>(Arrays.asList(
        "localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback", "metadata.google.internal", "169.254.169.254"
    ));

    private static final int[] STANDARD_HEIGHTS = new int[]{4320, 2160, 1440, 1080, 720, 480, 360};

    private final ExecutorService executor = Executors.newFixedThreadPool(3);
    private final ConcurrentHashMap<String, JobFlags> activeJobs = new ConcurrentHashMap<>();
    private final Object ytdlpLock = new Object();
    private volatile boolean ytdlpInitialized = false;

    private static volatile String pendingSharedUrl = null;
    private static volatile LocalMediaPlugin activeInstance = null;

    private ServerSocket qrServerSocket = null;
    private Thread qrServerThread = null;
    private volatile String qrAllowedToken = null;
    private volatile File qrAllowedFile = null;

    public static void setPendingSharedUrl(String url) {
        pendingSharedUrl = url;
        LocalMediaPlugin inst = activeInstance;
        if (inst != null && url != null) {
            JSObject payload = new JSObject();
            payload.put("url", url);
            inst.notifyListeners("sharedUrlReceived", payload);
        }
    }

    private static final class JobFlags {
        final AtomicBoolean paused = new AtomicBoolean(false);
        final AtomicBoolean cancelled = new AtomicBoolean(false);
    }

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        MediaPlaybackService.setCallback((isPlaying, currentSec, durationSec, ended, action) -> {
            JSObject payload = new JSObject();
            payload.put("isPlaying", isPlaying);
            payload.put("currentTime", currentSec);
            payload.put("duration", durationSec);
            payload.put("ended", ended);
            if (action != null) payload.put("action", action);
            notifyListeners("bgPlayback", payload);
        });
        executor.submit(() -> {
            try {
                ensureYtDlpReady();
            } catch (Exception ignored) {
            }
        });
    }

    private void ensureYtDlpReady() throws Exception {
        Context ctx = getContext().getApplicationContext();
        if (!ytdlpInitialized) {
            synchronized (ytdlpLock) {
                if (!ytdlpInitialized) {
                    YoutubeDL.getInstance().init(ctx);
                    FFmpeg.getInstance().init(ctx);
                    ytdlpInitialized = true;
                }
            }
        }
        tryUpdateYtDlp(ctx, false);
    }

    private void tryUpdateYtDlp(Context ctx, boolean force) {
        synchronized (ytdlpLock) {
            try {
                String currentVer = YoutubeDL.getInstance().version(ctx);
                boolean isOutdated = (currentVer == null || currentVer.trim().isEmpty() || currentVer.compareTo("2026") < 0);
                if (!force && !isOutdated) {
                    return;
                }
                try {
                    YoutubeDL.getInstance().updateYoutubeDL(ctx, YoutubeDL.UpdateChannel._NIGHTLY);
                } catch (Exception nightlyErr) {
                    YoutubeDL.getInstance().updateYoutubeDL(ctx, YoutubeDL.UpdateChannel._STABLE);
                }
            } catch (Exception ignored) {
                // Keep bundled binary if GitHub release update is unreachable
            }
        }
    }

    @PluginMethod
    public void updateEngine(PluginCall call) {
        executor.submit(() -> {
            try {
                Context ctx = getContext().getApplicationContext();
                if (!ytdlpInitialized) {
                    synchronized (ytdlpLock) {
                        if (!ytdlpInitialized) {
                            YoutubeDL.getInstance().init(ctx);
                            FFmpeg.getInstance().init(ctx);
                            ytdlpInitialized = true;
                        }
                    }
                }
                YoutubeDL.UpdateStatus status;
                try {
                    status = YoutubeDL.getInstance().updateYoutubeDL(ctx, YoutubeDL.UpdateChannel._NIGHTLY);
                } catch (Exception nightlyErr) {
                    status = YoutubeDL.getInstance().updateYoutubeDL(ctx, YoutubeDL.UpdateChannel._STABLE);
                }
                JSObject res = new JSObject();
                res.put("status", status != null ? status.name() : "DONE");
                res.put("version", YoutubeDL.getInstance().version(ctx));
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Update failed.");
            }
        });
    }

    private File getMediaDir() {
        File base = getContext().getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (base == null) {
            base = new File(getContext().getFilesDir(), "media");
        }
        File dir = new File(base, "MediaDownloaderPro");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private File getTempDir() {
        File dir = new File(getContext().getCacheDir(), "mdp_temp");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private File safeMediaFile(String filename) {
        String clean = new File(filename).getName();
        return new File(getMediaDir(), clean);
    }

    private void cleanupTempFiles(String jobUuid) {
        File[] list = getTempDir().listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.getName().startsWith(jobUuid + ".")) {
                f.delete();
            }
        }
    }

    private static void validateUrlSsrf(String rawUrl) throws Exception {
        URL parsed = new URL(rawUrl.trim());
        String scheme = parsed.getProtocol().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new IllegalArgumentException("Only HTTP and HTTPS URLs are permitted.");
        }
        if (parsed.getUserInfo() != null && !parsed.getUserInfo().isEmpty()) {
            throw new IllegalArgumentException("Embedded credentials in URLs are blocked.");
        }
        String host = parsed.getHost().toLowerCase(Locale.ROOT).replaceAll("\\.+$", "");
        if (host.isEmpty() || BLOCKED_HOSTS.contains(host) || host.endsWith(".local") || host.endsWith(".internal")) {
            throw new IllegalArgumentException("Access to local or internal hosts is blocked.");
        }
        InetAddress[] addrs = InetAddress.getAllByName(host);
        if (addrs == null || addrs.length == 0) {
            throw new IllegalArgumentException("Unable to resolve host: " + host);
        }
        for (InetAddress addr : addrs) {
            if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isLinkLocalAddress()
                    || addr.isSiteLocalAddress() || addr.isMulticastAddress()) {
                throw new IllegalArgumentException("Target resolves to a blocked private or loopback IP.");
            }
        }
    }

    private static HttpURLConnection openSafeConnection(String rawUrl, String method, long rangeStart) throws Exception {
        String current = rawUrl.trim();
        for (int hop = 0; hop < 5; hop++) {
            validateUrlSsrf(current);
            URL url = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestMethod(method);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36");
            if (rangeStart > 0) {
                conn.setRequestProperty("Range", "bytes=" + rangeStart + "-");
            }
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IllegalArgumentException("Redirect without location.");
                }
                current = new URL(url, loc).toString();
                continue;
            }
            return conn;
        }
        throw new IllegalArgumentException("Too many redirects.");
    }

    private static String sanitizeFilename(String input, String fallback) {
        if (input == null || input.trim().isEmpty()) return fallback;
        String cleaned = input.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]+", "_").trim();
        if (cleaned.isEmpty()) return fallback;
        return cleaned.length() > 120 ? cleaned.substring(0, 120) : cleaned;
    }

    private static String guessExt(String url, String contentType) {
        String path = url.split("\\?")[0].toLowerCase(Locale.ROOT);
        for (String ext : new String[]{"mp4", "webm", "mkv", "mov", "mp3", "m4a", "wav", "flac", "opus", "ogg", "jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"}) {
            if (path.endsWith("." + ext)) {
                return "jpeg".equals(ext) ? "jpg" : ext;
            }
        }
        if (contentType != null) {
            if (contentType.contains("image/jpeg") || contentType.contains("image/jpg")) return "jpg";
            if (contentType.contains("image/png")) return "png";
            if (contentType.contains("image/webp")) return "webp";
            if (contentType.contains("image/gif")) return "gif";
            if (contentType.contains("image/")) return "jpg";
            if (contentType.contains("webm")) return "webm";
            if (contentType.contains("mpeg") || contentType.contains("mp3")) return "mp3";
            if (contentType.contains("mp4") || contentType.contains("m4a")) return contentType.startsWith("audio/") ? "m4a" : "mp4";
            if (contentType.contains("ogg") || contentType.contains("opus")) return "opus";
            if (contentType.contains("wav")) return "wav";
            if (contentType.contains("flac")) return "flac";
        }
        return "mp4";
    }

    private static int snapStandardHeight(int rawDim) {
        if (rawDim <= 0) return 0;
        for (int h : STANDARD_HEIGHTS) {
            if (rawDim >= h - 40) return h;
        }
        return 360;
    }

    private static String qualityLabelForHeight(int h) {
        switch (h) {
            case 4320: return "4320p 8K";
            case 2160: return "2160p 4K";
            case 1440: return "1440p 2K";
            case 1080: return "1080p Full HD";
            case 720: return "720p HD";
            case 480: return "480p";
            default: return h + "p";
        }
    }

    @PluginMethod
    public void analyzeUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("URL is required.");
            return;
        }

        executor.submit(() -> {
            try {
                validateUrlSsrf(rawUrl);

                // 1. Check if URL points directly to a binary video/audio/image resource for fast downloading
                String directMediaUrl = null;
                String directContentType = "";
                long directContentLength = -1L;
                try {
                    HttpURLConnection headConn = openSafeConnection(rawUrl, "HEAD", 0);
                    int code = headConn.getResponseCode();
                    if (code == 405) {
                        headConn.disconnect();
                        headConn = openSafeConnection(rawUrl, "GET", 0);
                        code = headConn.getResponseCode();
                    }
                    if (code < 400) {
                        String ct = headConn.getContentType() != null ? headConn.getContentType().toLowerCase(Locale.ROOT) : "";
                        String lowerPath = headConn.getURL().getPath().toLowerCase(Locale.ROOT);
                        boolean isImgExt = lowerPath.matches(".*\\.(jpg|jpeg|png|webp|gif|bmp|avif)$");
                        if (ct.startsWith("video/") || ct.startsWith("audio/") || ct.startsWith("image/") || isImgExt) {
                            directMediaUrl = headConn.getURL().toString();
                            directContentType = ct;
                            directContentLength = headConn.getContentLengthLong();
                        }
                    }
                    headConn.disconnect();
                } catch (Exception ignored) {
                }

                if (directMediaUrl != null) {
                    resolveDirectAnalysis(call, directMediaUrl, directContentType, directContentLength, null);
                    return;
                }

                // 2. Run on-device Python + yt-dlp extractor using the phone's own internet
                try {
                    ensureYtDlpReady();
                    YoutubeDLRequest req = new YoutubeDLRequest(rawUrl.trim());
                    req.addOption("--no-playlist");
                    req.addOption("--no-warnings");
                    req.addOption("--no-update");
                    req.addOption("--no-cache-dir");
                    req.addOption("--socket-timeout", "20");

                    VideoInfo info;
                    try {
                        info = YoutubeDL.getInstance().getInfo(req);
                    } catch (Exception firstErr) {
                        String msg = firstErr.getMessage() != null ? firstErr.getMessage().toLowerCase(Locale.ROOT) : "";
                        boolean isNetworkOrSabr = msg.contains("403") || msg.contains("sabr") || msg.contains("forbidden")
                            || msg.contains("no address") || msg.contains("errno 7") || msg.contains("gaierror");
                        if (isNetworkOrSabr) {
                            YoutubeDLRequest retryReq = new YoutubeDLRequest(rawUrl.trim());
                            retryReq.addOption("--no-playlist");
                            retryReq.addOption("--no-warnings");
                            retryReq.addOption("--no-update");
                            retryReq.addOption("--no-cache-dir");
                            retryReq.addOption("--force-ipv4");
                            retryReq.addOption("--socket-timeout", "25");
                            if (msg.contains("403") || msg.contains("sabr") || msg.contains("forbidden")) {
                                retryReq.addOption("--extractor-args", "youtube:player_client=android_vr,tv,web_embedded");
                            }
                            info = YoutubeDL.getInstance().getInfo(retryReq);
                        } else {
                            throw firstErr;
                        }
                    }
                    if (info != null) {
                        resolveYtDlpAnalysis(call, rawUrl.trim(), info);
                        return;
                    }
                } catch (Exception ytdlpErr) {
                    // Fallback: attempt direct HTML5 / og:video extraction before surfacing yt-dlp error
                    try {
                        HttpURLConnection htmlConn = openSafeConnection(rawUrl, "GET", 0);
                        int hCode = htmlConn.getResponseCode();
                        String ct = htmlConn.getContentType() != null ? htmlConn.getContentType().toLowerCase(Locale.ROOT) : "";
                        String resolved = htmlConn.getURL().toString();
                        if (hCode < 400 && ct.contains("text/html")) {
                            String html = readLimitedText(htmlConn.getInputStream(), 262144);
                            htmlConn.disconnect();
                            String found = extractMediaFromHtml(html, resolved);
                            boolean foundImage = false;
                            if (found == null) {
                                found = extractImageFromHtml(html, resolved);
                                foundImage = (found != null);
                            }
                            if (found != null) {
                                String mCt = foundImage ? "image/jpeg" : "";
                                long mLen = -1L;
                                try {
                                    HttpURLConnection mHead = openSafeConnection(found, "HEAD", 0);
                                    if (mHead.getResponseCode() < 400) {
                                        if (mHead.getContentType() != null && !mHead.getContentType().isEmpty()) {
                                            mCt = mHead.getContentType().toLowerCase(Locale.ROOT);
                                        }
                                        mLen = mHead.getContentLengthLong();
                                    }
                                    mHead.disconnect();
                                } catch (Exception ignored) {
                                }
                                resolveDirectAnalysis(call, found, mCt, mLen, extractHtmlTitle(html));
                                return;
                            }
                        } else {
                            htmlConn.disconnect();
                        }
                    } catch (Exception ignored) {
                    }
                    String errMsg = ytdlpErr.getMessage() != null ? ytdlpErr.getMessage() : "Unable to analyze URL on phone.";
                    call.reject(errMsg);
                    return;
                }

                call.reject("Unable to extract media info on phone.");
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Analysis failed.");
            }
        });
    }

    private void resolveYtDlpAnalysis(PluginCall call, String originalUrl, VideoInfo info) throws Exception {
        String provider = info.getExtractor() != null && !info.getExtractor().trim().isEmpty()
            ? info.getExtractor().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_]+", "_")
            : "ytdlp_phone";
        String extractorName = info.getExtractorKey() != null && !info.getExtractorKey().trim().isEmpty()
            ? info.getExtractorKey()
            : "On-Device Engine";
        String title = sanitizeFilename(info.getTitle(), "Phone Media");
        String author = info.getUploader() != null ? info.getUploader() : "";
        String thumb = info.getThumbnail();
        Integer durationSec = info.getDuration() > 0 ? info.getDuration() : null;

        Map<Integer, Long> mp4Sizes = new HashMap<>();
        Map<Integer, Long> webmSizes = new HashMap<>();

        List<VideoFormat> rawFormats = info.getFormats();
        if (rawFormats != null) {
            for (VideoFormat fmt : rawFormats) {
                String vcodec = fmt.getVcodec() != null ? fmt.getVcodec() : "none";
                int w = fmt.getWidth();
                int h = fmt.getHeight();
                if ("none".equalsIgnoreCase(vcodec) || (h <= 0 && w <= 0)) {
                    continue;
                }
                int shortSide = (w > 0 && h > 0) ? Math.min(w, h) : Math.max(w, h);
                int snapped = snapStandardHeight(shortSide);
                String ext = fmt.getExt() != null ? fmt.getExt().toLowerCase(Locale.ROOT) : "mp4";
                long sz = fmt.getFileSize() > 0 ? fmt.getFileSize() : fmt.getFileSizeApproximate();
                if ("webm".equals(ext)) {
                    if (!webmSizes.containsKey(snapped) || sz > webmSizes.get(snapped)) {
                        webmSizes.put(snapped, sz);
                    }
                } else {
                    if (!mp4Sizes.containsKey(snapped) || sz > mp4Sizes.get(snapped)) {
                        mp4Sizes.put(snapped, sz);
                    }
                }
            }
        }

        JSArray formats = new JSArray();
        for (int h : STANDARD_HEIGHTS) {
            if (mp4Sizes.containsKey(h)) {
                long sz = mp4Sizes.get(h);
                JSObject opt = new JSObject();
                opt.put("format_id", "bestvideo[height<=" + h + "][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=" + h + "]+bestaudio/best[height<=" + h + "]/best");
                opt.put("kind", "video");
                opt.put("container", "mp4");
                opt.put("quality_label", qualityLabelForHeight(h));
                opt.put("filesize_bytes", sz > 0 ? sz : null);
                opt.put("needs_merge", true);
                formats.put(opt);
            }
        }
        for (int h : STANDARD_HEIGHTS) {
            if (webmSizes.containsKey(h)) {
                long sz = webmSizes.get(h);
                JSObject opt = new JSObject();
                opt.put("format_id", "bestvideo[height<=" + h + "][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=" + h + "]+bestaudio/best[height<=" + h + "]/best");
                opt.put("kind", "video");
                opt.put("container", "webm");
                opt.put("quality_label", qualityLabelForHeight(h));
                opt.put("filesize_bytes", sz > 0 ? sz : null);
                opt.put("needs_merge", true);
                formats.put(opt);
            }
        }

        if (formats.length() == 0) {
            JSObject bestOpt = new JSObject();
            bestOpt.put("format_id", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best");
            bestOpt.put("kind", "video");
            bestOpt.put("container", "mp4");
            bestOpt.put("quality_label", info.getResolution() != null ? info.getResolution() : "Auto Best Quality");
            long approx = info.getFileSize() > 0 ? info.getFileSize() : info.getFileSizeApproximate();
            bestOpt.put("filesize_bytes", approx > 0 ? approx : null);
            bestOpt.put("needs_merge", true);
            formats.put(bestOpt);
        }

        JSObject audioOpt = new JSObject();
        audioOpt.put("format_id", "bestaudio/best");
        audioOpt.put("kind", "audio");
        audioOpt.put("container", "mp3");
        audioOpt.put("quality_label", "Audio Extraction (FFmpeg On-Device)");
        audioOpt.put("filesize_bytes", null);
        audioOpt.put("needs_merge", false);
        formats.put(audioOpt);

        JSObject caps = new JSObject();
        caps.put("provider", provider);
        caps.put("display_name", extractorName + " (Phone Engine)");
        caps.put("supports_video", true);
        caps.put("supports_audio", true);
        caps.put("supports_playlists", false);
        caps.put("supports_pause_resume", false);
        caps.put("requires_compliance_notice", true);

        JSObject res = new JSObject();
        res.put("url", info.getWebpageUrl() != null ? info.getWebpageUrl() : originalUrl);
        res.put("provider", provider);
        res.put("capabilities", caps);
        res.put("is_playlist", false);
        res.put("title", title);
        res.put("thumbnail_url", thumb);
        res.put("duration_seconds", durationSec);
        res.put("author", author);
        res.put("source_is_lossy", true);
        res.put("formats", formats);
        res.put("available_subtitles", new JSArray());
        res.put("playlist_items", new JSArray());
        res.put("compliance_notice", "Phone Server Engine: Extracted directly on your device using embedded Python + yt-dlp + FFmpeg over your phone's internet connection.");
        call.resolve(res);
    }

    private void resolveDirectAnalysis(PluginCall call, String targetMediaUrl, String contentType, long contentLength, String htmlTitle) throws Exception {
        String ext = guessExt(targetMediaUrl, contentType);
        boolean isImageOnly = contentType.startsWith("image/") || ext.equals("jpg") || ext.equals("jpeg")
            || ext.equals("png") || ext.equals("webp") || ext.equals("gif") || ext.equals("bmp") || ext.equals("avif");
        boolean isAudioOnly = !isImageOnly && (contentType.startsWith("audio/") || ext.equals("mp3") || ext.equals("m4a")
            || ext.equals("wav") || ext.equals("flac") || ext.equals("opus") || ext.equals("ogg"));

        String urlPathName = new URL(targetMediaUrl).getPath();
        String baseName = new File(urlPathName).getName();
        if (baseName.contains(".")) baseName = baseName.substring(0, baseName.lastIndexOf('.'));
        String title = sanitizeFilename(htmlTitle != null && !htmlTitle.isEmpty() ? htmlTitle : baseName, isImageOnly ? "Phone Image" : "Phone Direct Media");

        JSArray formats = new JSArray();
        if (isImageOnly) {
            String cleanExt = ("jpeg".equals(ext) || "bmp".equals(ext) || "avif".equals(ext)) ? "jpg" : ext;
            if (!cleanExt.equals("jpg") && !cleanExt.equals("png") && !cleanExt.equals("webp") && !cleanExt.equals("gif")) {
                cleanExt = "jpg";
            }
            JSObject imgOrig = new JSObject();
            imgOrig.put("format_id", "phone_source_image");
            imgOrig.put("kind", "image");
            imgOrig.put("container", cleanExt);
            imgOrig.put("quality_label", "Original Image (" + cleanExt.toUpperCase(Locale.ROOT) + ")");
            imgOrig.put("filesize_bytes", contentLength > 0 ? contentLength : null);
            imgOrig.put("needs_merge", false);
            formats.put(imgOrig);

            for (String conv : new String[]{"jpg", "png", "webp"}) {
                if (!conv.equals(cleanExt)) {
                    JSObject convOpt = new JSObject();
                    convOpt.put("format_id", "phone_convert_" + conv);
                    convOpt.put("kind", "image");
                    convOpt.put("container", conv);
                    convOpt.put("quality_label", "Convert to " + conv.toUpperCase(Locale.ROOT));
                    convOpt.put("filesize_bytes", null);
                    convOpt.put("needs_merge", false);
                    formats.put(convOpt);
                }
            }
        } else {
            if (!isAudioOnly) {
                JSObject vOrig = new JSObject();
                vOrig.put("format_id", "phone_source_video");
                vOrig.put("kind", "video");
                vOrig.put("container", ext.equals("webm") ? "webm" : "mp4");
                vOrig.put("quality_label", "Source (" + ext.toUpperCase(Locale.ROOT) + ")");
                vOrig.put("filesize_bytes", contentLength > 0 ? contentLength : null);
                vOrig.put("needs_merge", false);
                formats.put(vOrig);
            }

            JSObject aM4a = new JSObject();
            aM4a.put("format_id", "phone_extract_m4a");
            aM4a.put("kind", "audio");
            aM4a.put("container", isAudioOnly ? ext : "m4a");
            aM4a.put("quality_label", isAudioOnly ? ("Source (" + ext.toUpperCase(Locale.ROOT) + ")") : "Extract Audio (M4A On-Device)");
            aM4a.put("filesize_bytes", isAudioOnly && contentLength > 0 ? contentLength : null);
            aM4a.put("needs_merge", false);
            formats.put(aM4a);
        }

        JSObject caps = new JSObject();
        caps.put("provider", "phone_local");
        caps.put("display_name", "Direct HTTP Engine (Phone)");
        caps.put("supports_video", !isImageOnly);
        caps.put("supports_audio", !isImageOnly);
        caps.put("supports_images", isImageOnly);
        caps.put("supports_playlists", false);
        caps.put("supports_pause_resume", true);
        caps.put("requires_compliance_notice", true);

        JSObject res = new JSObject();
        res.put("url", targetMediaUrl);
        res.put("provider", "phone_local");
        res.put("capabilities", caps);
        res.put("is_playlist", false);
        res.put("title", title);
        res.put("author", new URL(targetMediaUrl).getHost());
        if (isImageOnly) {
            res.put("thumbnail_url", targetMediaUrl);
        }
        res.put("source_is_lossy", true);
        res.put("formats", formats);
        res.put("available_subtitles", new JSArray());
        res.put("playlist_items", new JSArray());
        res.put("compliance_notice", "Phone Server Engine: Downloads directly onto your phone with HTTP Range pause/resume and native audio/trim support.");
        call.resolve(res);
    }

    private static String readLimitedText(InputStream in, int maxBytes) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while (total < maxBytes && (n = in.read(buf, 0, Math.min(buf.length, maxBytes - total))) != -1) {
            out.write(buf, 0, n);
            total += n;
        }
        return out.toString(StandardCharsets.UTF_8.name());
    }

    private static String extractHtmlTitle(String html) {
        Matcher m = Pattern.compile("<title[^>]*>([^<]+)</title>", Pattern.CASE_INSENSITIVE).matcher(html);
        if (m.find()) {
            return m.group(1).trim();
        }
        return null;
    }

    private static String extractMediaFromHtml(String html, String baseUrl) {
        List<Pattern> patterns = Arrays.asList(
            Pattern.compile("<meta[^>]+(?:property|name)=[\"'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)[\"'][^>]+content=[\"'](https?://[^\"'\\s>]+)[\"']", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\"(?:contentUrl|embedUrl|videoUrl)\"\\s*:\\s*\"(https?:\\\\?/\\\\?/[^\"]+\\.(?:mp4|webm|mp3|m4a)(?:\\?[^\"]*)?)\"", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:src|data-src|content)=[\"'](https?://[^\"'\\s>]+\\.(?:mp4|webm|mp3|m4a|wav|opus)(?:\\?[^\"'\\s>]*)?|/[^\"'\\s>]+\\.(?:mp4|webm|mp3|m4a))[\"']", Pattern.CASE_INSENSITIVE)
        );
        for (Pattern p : patterns) {
            Matcher m = p.matcher(html);
            if (m.find()) {
                try {
                    String raw = m.group(1).replace("\\/", "/");
                    return new URL(new URL(baseUrl), raw).toString();
                } catch (Exception ignored) {
                }
            }
        }
        return null;
    }

    private static String extractImageFromHtml(String html, String baseUrl) {
        List<Pattern> patterns = Arrays.asList(
            Pattern.compile("<meta[^>]+(?:property|name)=[\"'](?:og:image:secure_url|og:image:url|og:image|twitter:image:src|twitter:image)[\"'][^>]+content=[\"']([^\"'\\s>]+)[\"']", Pattern.CASE_INSENSITIVE),
            Pattern.compile("<meta[^>]+content=[\"']([^\"'\\s>]+)[\"'][^>]+(?:property|name)=[\"'](?:og:image:secure_url|og:image|twitter:image)[\"']", Pattern.CASE_INSENSITIVE),
            Pattern.compile("<link[^>]+rel=[\"']image_src[\"'][^>]+href=[\"']([^\"'\\s>]+)[\"']", Pattern.CASE_INSENSITIVE),
            Pattern.compile("<img[^>]+(?:src|data-src)=[\"'](https?://[^\"'\\s>]+\\.(?:jpg|jpeg|png|webp|gif|avif)(?:\\?[^\"'\\s>]*)?)[\"']", Pattern.CASE_INSENSITIVE),
            Pattern.compile("<img[^>]+(?:src|data-src)=[\"']([^\"'\\s>]+)[\"']", Pattern.CASE_INSENSITIVE)
        );
        for (Pattern p : patterns) {
            Matcher m = p.matcher(html);
            while (m.find()) {
                try {
                    String raw = m.group(1).trim().replace("\\/", "/");
                    if (raw.isEmpty() || raw.startsWith("data:") || raw.toLowerCase(Locale.ROOT).endsWith(".svg") || raw.toLowerCase(Locale.ROOT).contains("favicon")) {
                        continue;
                    }
                    return new URL(new URL(baseUrl), raw).toString();
                } catch (Exception ignored) {
                }
            }
        }
        return null;
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        String jobUuid = call.getString("job_uuid");
        String url = call.getString("url");
        String provider = call.getString("provider", "ytdlp_phone");
        String mediaType = call.getString("media_type", "video");
        String targetFormat = call.getString("target_format", "mp4");
        String formatId = call.getString("format_id", "");
        Integer audioBitrateObj = call.getInt("audio_bitrate_kbps", 192);
        int audioBitrate = audioBitrateObj != null ? audioBitrateObj : 192;
        String title = call.getString("title", "Phone Media");
        String trimStart = call.getString("trim_start", "");
        String trimEnd = call.getString("trim_end", "");
        String subtitleLang = call.getString("subtitle_lang", "");
        boolean burnSubtitles = Boolean.TRUE.equals(call.getBoolean("burn_subtitles", false));
        Integer videoResolution = call.getInt("video_resolution");
        Integer compressionCrf = call.getInt("compression_crf");

        if (jobUuid == null || url == null) {
            call.reject("Missing job_uuid or url.");
            return;
        }

        JobFlags flags = new JobFlags();
        activeJobs.put(jobUuid, flags);

        JSObject accepted = new JSObject();
        accepted.put("job_uuid", jobUuid);
        accepted.put("status", "downloading");
        call.resolve(accepted);

        boolean useDirectHttp = "phone_local".equals(provider) && (formatId == null || formatId.isEmpty() || formatId.startsWith("phone_"));
        if (useDirectHttp) {
            runDirectHttpDownload(jobUuid, url, mediaType, targetFormat, title, trimStart, trimEnd, flags);
        } else {
            runYtDlpDownload(jobUuid, url, mediaType, targetFormat, formatId, audioBitrate, title, trimStart, trimEnd,
                    subtitleLang, burnSubtitles, videoResolution, compressionCrf, flags);
        }
    }

    private YoutubeDLRequest buildYtDlpDownloadRequest(String url, String mediaType, String targetFormat,
                                                         String formatId, int audioBitrate, String outTemplate,
                                                         String trimStart, String trimEnd, String subtitleLang,
                                                         boolean fallbackClient, boolean forceIpv4) {
        YoutubeDLRequest req = new YoutubeDLRequest(url.trim());
        req.addOption("-o", outTemplate);
        req.addOption("--no-playlist");
        req.addOption("--newline");
        req.addOption("--no-mtime");
        req.addOption("--no-update");
        req.addOption("--no-cache-dir");
        req.addOption("--socket-timeout", "25");
        req.addOption("--retries", "3");
        req.addOption("--fragment-retries", "3");
        if (forceIpv4) {
            req.addOption("--force-ipv4");
        }
        if (fallbackClient) {
            req.addOption("--extractor-args", "youtube:player_client=android_vr,tv,web_embedded");
        }
        if (subtitleLang != null && !subtitleLang.trim().isEmpty() && subtitleLang.matches("[a-zA-Z0-9_-]{2,15}")) {
            req.addOption("--write-subs");
            req.addOption("--write-auto-subs");
            req.addOption("--sub-langs", subtitleLang.trim());
            req.addOption("--convert-subs", "srt");
        }

        if ("audio".equals(mediaType)) {
            req.addOption("-f", "bestaudio/best");
            req.addOption("-x");
            req.addOption("--audio-format", targetFormat.toLowerCase(Locale.ROOT));
            req.addOption("--audio-quality", audioBitrate + "K");
        } else {
            String fmtExpr = (formatId != null && !formatId.isEmpty() && !formatId.startsWith("phone_"))
                ? formatId
                : "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best";
            req.addOption("-f", fmtExpr);
            req.addOption("--merge-output-format", "webm".equalsIgnoreCase(targetFormat) ? "webm" : "mp4");
        }

        boolean hasStart = trimStart != null && !trimStart.trim().isEmpty();
        boolean hasEnd = trimEnd != null && !trimEnd.trim().isEmpty();
        if (hasStart || hasEnd) {
            String ts = hasStart ? trimStart.trim() : "00:00";
            String te = hasEnd ? trimEnd.trim() : "inf";
            req.addOption("--download-sections", "*" + ts + "-" + te);
            req.addOption("--force-keyframes-at-cuts");
        }
        return req;
    }

    private void runYtDlpExecute(YoutubeDLRequest req, String jobUuid, JobFlags flags) throws Exception {
        final long[] lastEmit = new long[]{0L};
        YoutubeDL.getInstance().execute(req, jobUuid, (progress, etaInSeconds, line) -> {
            if (flags.cancelled.get()) {
                YoutubeDL.getInstance().destroyProcessById(jobUuid);
                return Unit.INSTANCE;
            }
            long now = System.nanoTime();
            if (now - lastEmit[0] > 350_000_000L || (progress != null && progress >= 99.0f)) {
                lastEmit[0] = now;
                double pct = (progress != null && progress >= 0.0f) ? Math.min(96.0, progress.doubleValue()) : 12.0;
                Integer eta = (etaInSeconds != null && etaInSeconds >= 0L) ? etaInSeconds.intValue() : null;
                String msg = (line != null && !line.trim().isEmpty()) ? line.trim() : "Downloading via yt-dlp on phone...";
                if (msg.length() > 96) msg = msg.substring(0, 96);
                String st = pct >= 95.0 ? "converting" : "downloading";
                emitProgress(jobUuid, st, pct, 0L, null, 0.0, eta, msg, null, null);
            }
            return Unit.INSTANCE;
        });
    }

    private void runYtDlpDownload(String jobUuid, String url, String mediaType, String targetFormat,
                                  String formatId, int audioBitrate, String title,
                                  String trimStart, String trimEnd, String subtitleLang,
                                  boolean burnSubtitles, Integer videoResolution, Integer compressionCrf,
                                  JobFlags flags) {
        executor.submit(() -> {
            try {
                validateUrlSsrf(url);
                ensureYtDlpReady();

                String outTemplate = new File(getTempDir(), jobUuid + ".%(ext)s").getAbsolutePath();
                YoutubeDLRequest req = buildYtDlpDownloadRequest(
                    url, mediaType, targetFormat, formatId, audioBitrate, outTemplate, trimStart, trimEnd, subtitleLang, false, false
                );

                emitProgress(jobUuid, "downloading", 1.0, 0L, null, 0.0, null, "Starting yt-dlp on phone...", null, null);

                boolean usedJavaFallback = false;
                try {
                    runYtDlpExecute(req, jobUuid, flags);
                } catch (Exception firstErr) {
                    String errText = firstErr.getMessage() != null ? firstErr.getMessage().toLowerCase(Locale.ROOT) : "";
                    boolean isDnsErr = errText.contains("no address") || errText.contains("errno 7") || errText.contains("gaierror");
                    boolean isSabrErr = errText.contains("403") || errText.contains("sabr") || errText.contains("forbidden");
                    if (flags.cancelled.get() || (!isDnsErr && !isSabrErr)) {
                        throw firstErr;
                    }
                    cleanupTempFiles(jobUuid);
                    if (isSabrErr) {
                        emitProgress(jobUuid, "downloading", 3.0, 0L, null, 0.0, null, "Updating yt-dlp & retrying stream...", null, null);
                        tryUpdateYtDlp(getContext().getApplicationContext(), true);
                    } else {
                        emitProgress(jobUuid, "downloading", 3.0, 0L, null, 0.0, null, "Retrying download over IPv4...", null, null);
                    }
                    try {
                        YoutubeDLRequest retryReq = buildYtDlpDownloadRequest(
                            url, mediaType, targetFormat, formatId, audioBitrate, outTemplate, trimStart, trimEnd, subtitleLang, isSabrErr, isDnsErr
                        );
                        runYtDlpExecute(retryReq, jobUuid, flags);
                    } catch (Exception secondErr) {
                        String err2 = secondErr.getMessage() != null ? secondErr.getMessage().toLowerCase(Locale.ROOT) : "";
                        boolean stillDns = err2.contains("no address") || err2.contains("errno 7") || err2.contains("gaierror");
                        if (flags.cancelled.get() || !stillDns) {
                            throw secondErr;
                        }
                        cleanupTempFiles(jobUuid);
                        usedJavaFallback = fallbackJavaStreamDownload(jobUuid, url, mediaType, formatId, title, trimStart, trimEnd, flags);
                    }
                }

                if (usedJavaFallback) {
                    return;
                }

                if (flags.cancelled.get()) {
                    cleanupTempFiles(jobUuid);
                    emitProgress(jobUuid, "cancelled", 0.0, 0L, null, 0.0, null, "Cancelled", null, null);
                    return;
                }

                File produced = findProducedTempFile(jobUuid);
                if (produced == null || !produced.exists() || produced.length() == 0) {
                    throw new IllegalStateException("Engine finished without producing output file.");
                }

                validateMagicBytes(produced);

                String ext = guessExt(produced.getName(), null);
                File subFile = findTempSubtitleFile(jobUuid);
                String savedSubFilename = null;
                if (subFile != null && subFile.exists()) {
                    File destSub = new File(getMediaDir(), jobUuid + ".srt");
                    copyFile(subFile, destSub);
                    savedSubFilename = destSub.getName();
                }

                File finalFile = new File(getMediaDir(), jobUuid + "." + ext);
                boolean needsFfmpegPost = "video".equals(mediaType) && (
                    (burnSubtitles && savedSubFilename != null)
                    || videoResolution != null
                    || compressionCrf != null
                );

                if (needsFfmpegPost) {
                    emitProgress(jobUuid, "converting", 93.0, produced.length(), produced.length(), 0.0, null,
                        "Applying FFmpeg compression / burned subtitles on phone...", null, null);
                    File burnFile = (burnSubtitles && savedSubFilename != null) ? new File(getMediaDir(), savedSubFilename) : null;
                    File outTarget = new File(getMediaDir(), jobUuid + ".mp4");
                    ext = "mp4";
                    runBundledFfmpegVideoProcess(produced, outTarget, videoResolution, compressionCrf, burnFile, null, null);
                    finalFile = outTarget;
                    produced.delete();
                } else {
                    if (!produced.renameTo(finalFile)) {
                        copyFile(produced, finalFile);
                        produced.delete();
                    }
                }
                cleanupTempFiles(jobUuid);

                JSObject result = finalizeMediaMetadata(jobUuid, finalFile, title, ext, mediaType);
                if (savedSubFilename != null) {
                    result.put("subtitle_filename", savedSubFilename);
                    result.put("subtitle_lang", subtitleLang);
                }
                exportToPublicDownloads(finalFile, result.getString("display_filename"));
                emitProgress(jobUuid, "completed", 100.0, finalFile.length(), finalFile.length(), 0.0, 0, "Saved on phone", null, result);
            } catch (YoutubeDL.CanceledException cancelled) {
                cleanupTempFiles(jobUuid);
                emitProgress(jobUuid, "cancelled", 0.0, 0L, null, 0.0, null, "Cancelled", null, null);
            } catch (Exception e) {
                cleanupTempFiles(jobUuid);
                emitProgress(jobUuid, "failed", 0.0, 0L, null, 0.0, null, "Failed", e.getMessage() != null ? e.getMessage() : "yt-dlp failed on phone", null);
            } finally {
                activeJobs.remove(jobUuid);
            }
        });
    }

    private File findProducedTempFile(String jobUuid) {
        File[] files = getTempDir().listFiles();
        if (files == null) return null;
        File best = null;
        for (File f : files) {
            String n = f.getName();
            if (!n.startsWith(jobUuid + ".")) continue;
            if (n.endsWith(".part") || n.endsWith(".ytdl") || n.endsWith(".temp") || n.endsWith(".srt") || n.endsWith(".vtt")) continue;
            if (best == null || f.length() > best.length()) {
                best = f;
            }
        }
        return best;
    }

    private File findTempSubtitleFile(String jobUuid) {
        File[] files = getTempDir().listFiles();
        if (files == null) return null;
        for (File f : files) {
            String n = f.getName();
            if (n.startsWith(jobUuid + ".") && (n.endsWith(".srt") || n.endsWith(".vtt"))) {
                return f;
            }
        }
        return null;
    }

    private boolean fallbackJavaStreamDownload(String jobUuid, String url, String mediaType, String formatId,
                                             String title, String trimStart, String trimEnd, JobFlags flags) throws Exception {
        emitProgress(jobUuid, "downloading", 4.0, 0L, null, 0.0, null, "Resolving direct CDN stream via Android DNS...", null, null);

        YoutubeDLRequest infoReq = new YoutubeDLRequest(url.trim());
        infoReq.addOption("--no-playlist");
        infoReq.addOption("--no-warnings");
        infoReq.addOption("--no-update");
        infoReq.addOption("--no-cache-dir");
        infoReq.addOption("--socket-timeout", "25");
        infoReq.addOption("--extractor-args", "youtube:player_client=android_vr,tv,web_embedded");

        VideoInfo info = YoutubeDL.getInstance().getInfo(infoReq);
        if (info == null || info.getFormats() == null || info.getFormats().isEmpty()) {
            throw new IllegalStateException("No downloadable stream URLs resolved on device.");
        }

        int targetHeight = 1080;
        if (formatId != null) {
            Matcher m = Pattern.compile("height<=(\\d+)").matcher(formatId);
            if (m.find()) {
                try {
                    targetHeight = Integer.parseInt(m.group(1));
                } catch (NumberFormatException ignored) {
                }
            }
        }

        VideoFormat bestProg = null;
        VideoFormat bestVid = null;
        VideoFormat bestAud = null;

        for (VideoFormat fmt : info.getFormats()) {
            String fUrl = fmt.getUrl();
            if (fUrl == null || (!fUrl.startsWith("http://") && !fUrl.startsWith("https://"))) continue;
            String vcodec = fmt.getVcodec() != null ? fmt.getVcodec() : "none";
            String acodec = fmt.getAcodec() != null ? fmt.getAcodec() : "none";
            String ext = fmt.getExt() != null ? fmt.getExt().toLowerCase(Locale.ROOT) : "";
            boolean hasV = !"none".equalsIgnoreCase(vcodec);
            boolean hasA = !"none".equalsIgnoreCase(acodec);

            if (hasV && hasA && "mp4".equals(ext)) {
                int q = (fmt.getWidth() > 0 && fmt.getHeight() > 0) ? Math.min(fmt.getWidth(), fmt.getHeight()) : fmt.getHeight();
                if (q <= targetHeight + 40 && (bestProg == null || q > bestProg.getHeight())) {
                    bestProg = fmt;
                }
            } else if (hasV && !hasA && "mp4".equals(ext)) {
                int q = (fmt.getWidth() > 0 && fmt.getHeight() > 0) ? Math.min(fmt.getWidth(), fmt.getHeight()) : fmt.getHeight();
                boolean isAvc = vcodec.toLowerCase(Locale.ROOT).startsWith("avc");
                if (q <= targetHeight + 40) {
                    if (bestVid == null || q > bestVid.getHeight() || (q == bestVid.getHeight() && isAvc)) {
                        bestVid = fmt;
                    }
                }
            } else if (!hasV && hasA) {
                boolean isM4a = "m4a".equals(ext) || "mp4".equals(ext) || acodec.toLowerCase(Locale.ROOT).contains("mp4a");
                if (isM4a && (bestAud == null || fmt.getTbr() > bestAud.getTbr())) {
                    bestAud = fmt;
                }
            }
        }

        if ("audio".equals(mediaType)) {
            VideoFormat srcAud = bestAud != null ? bestAud : bestProg;
            if (srcAud == null) {
                throw new IllegalStateException("No compatible audio stream found.");
            }
            File tmpA = new File(getTempDir(), jobUuid + "_a.m4a");
            downloadUrlWithHeaders(srcAud.getUrl(), srcAud.getHttpHeaders(), tmpA, jobUuid, 5.0, 88.0, flags);
            validateMagicBytes(tmpA);

            File finalFile = new File(getMediaDir(), jobUuid + ".m4a");
            boolean needsTrim = (trimStart != null && !trimStart.trim().isEmpty()) || (trimEnd != null && !trimEnd.trim().isEmpty());
            if (needsTrim || srcAud == bestProg) {
                emitProgress(jobUuid, "converting", 92.0, tmpA.length(), tmpA.length(), 0.0, null, "Processing audio with MediaMuxer...", null, null);
                remuxOrTrimWithMediaMuxer(tmpA, finalFile, true, trimStart, trimEnd);
                tmpA.delete();
            } else if (!tmpA.renameTo(finalFile)) {
                copyFile(tmpA, finalFile);
                tmpA.delete();
            }
            JSObject result = finalizeMediaMetadata(jobUuid, finalFile, title, "m4a", "audio");
            exportToPublicDownloads(finalFile, result.getString("display_filename"));
            emitProgress(jobUuid, "completed", 100.0, finalFile.length(), finalFile.length(), 0.0, 0, "Saved on phone", null, result);
            return true;
        }

        File finalFile = new File(getMediaDir(), jobUuid + ".mp4");
        boolean needsTrim = (trimStart != null && !trimStart.trim().isEmpty()) || (trimEnd != null && !trimEnd.trim().isEmpty());
        if (bestVid != null && bestAud != null) {
            File tmpV = new File(getTempDir(), jobUuid + "_v.mp4");
            File tmpA = new File(getTempDir(), jobUuid + "_a.m4a");
            downloadUrlWithHeaders(bestVid.getUrl(), bestVid.getHttpHeaders(), tmpV, jobUuid, 5.0, 62.0, flags);
            downloadUrlWithHeaders(bestAud.getUrl(), bestAud.getHttpHeaders(), tmpA, jobUuid, 62.0, 88.0, flags);
            validateMagicBytes(tmpV);
            validateMagicBytes(tmpA);
            emitProgress(jobUuid, "converting", 90.0, tmpV.length() + tmpA.length(), tmpV.length() + tmpA.length(), 0.0, null, "Muxing video & audio on device...", null, null);
            muxDualFilesWithMediaMuxer(tmpV, tmpA, finalFile, trimStart, trimEnd);
            tmpV.delete();
            tmpA.delete();
        } else if (bestProg != null) {
            File tmpP = new File(getTempDir(), jobUuid + "_p.mp4");
            downloadUrlWithHeaders(bestProg.getUrl(), bestProg.getHttpHeaders(), tmpP, jobUuid, 5.0, 90.0, flags);
            validateMagicBytes(tmpP);
            if (needsTrim) {
                emitProgress(jobUuid, "converting", 92.0, tmpP.length(), tmpP.length(), 0.0, null, "Trimming clip with MediaMuxer...", null, null);
                remuxOrTrimWithMediaMuxer(tmpP, finalFile, false, trimStart, trimEnd);
                tmpP.delete();
            } else if (!tmpP.renameTo(finalFile)) {
                copyFile(tmpP, finalFile);
                tmpP.delete();
            }
        } else {
            throw new IllegalStateException("No compatible MP4 stream resolved via Android DNS.");
        }

        JSObject result = finalizeMediaMetadata(jobUuid, finalFile, title, "mp4", "video");
        exportToPublicDownloads(finalFile, result.getString("display_filename"));
        emitProgress(jobUuid, "completed", 100.0, finalFile.length(), finalFile.length(), 0.0, 0, "Saved on phone", null, result);
        return true;
    }

    private void downloadUrlWithHeaders(String rawUrl, Map<String, String> headers, File dst,
                                        String jobUuid, double pctStart, double pctEnd, JobFlags flags) throws Exception {
        String current = rawUrl.trim();
        HttpURLConnection conn = null;
        for (int hop = 0; hop < 5; hop++) {
            validateUrlSsrf(current);
            URL u = new URL(current);
            conn = (HttpURLConnection) u.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(35000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36");
            if (headers != null) {
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    if (e.getKey() != null && e.getValue() != null) {
                        conn.setRequestProperty(e.getKey(), e.getValue());
                    }
                }
            }
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) throw new IllegalStateException("Redirect without location.");
                current = new URL(u, loc).toString();
                continue;
            }
            if (code >= 400) {
                conn.disconnect();
                throw new IllegalStateException("CDN HTTP error " + code);
            }
            break;
        }
        if (conn == null) throw new IllegalStateException("Connection failed.");

        try (InputStream in = new BufferedInputStream(conn.getInputStream());
             FileOutputStream out = new FileOutputStream(dst)) {
            long totalLen = conn.getContentLengthLong();
            Long totalObj = totalLen > 0 ? totalLen : null;
            byte[] buf = new byte[65536];
            long dl = 0;
            long winStart = System.nanoTime();
            long winBytes = 0;
            long lastEmit = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                if (flags.cancelled.get()) {
                    dst.delete();
                    throw new YoutubeDL.CanceledException();
                }
                out.write(buf, 0, n);
                dl += n;
                winBytes += n;
                long now = System.nanoTime();
                double elapsedSec = (now - winStart) / 1_000_000_000.0;
                double speed = elapsedSec > 0.2 ? (winBytes / elapsedSec) : 0.0;
                if (elapsedSec >= 1.0) {
                    winStart = now;
                    winBytes = 0;
                }
                if (now - lastEmit > 350_000_000L) {
                    lastEmit = now;
                    double frac = (totalObj != null && totalObj > 0) ? Math.min(1.0, (double) dl / totalObj) : 0.5;
                    double pct = pctStart + (pctEnd - pctStart) * frac;
                    Integer eta = (totalObj != null && speed > 0) ? (int) ((totalObj - dl) / speed) : null;
                    emitProgress(jobUuid, "downloading", pct, dl, totalObj, speed, eta, "Downloading stream on Android DNS...", null, null);
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    private static void muxDualFilesWithMediaMuxer(File videoFile, File audioFile, File dst,
                                                   String trimStart, String trimEnd) throws Exception {
        long startUs = parseTimestampUs(trimStart);
        long endUs = parseTimestampUs(trimEnd);
        if (startUs >= 0 && endUs >= 0 && endUs <= startUs) {
            throw new IllegalArgumentException("Trim end time must be greater than start time.");
        }

        MediaExtractor vExt = new MediaExtractor();
        MediaExtractor aExt = new MediaExtractor();
        vExt.setDataSource(videoFile.getAbsolutePath());
        aExt.setDataSource(audioFile.getAbsolutePath());
        MediaMuxer muxer = new MediaMuxer(dst.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);

        int vSrcTrack = -1;
        int vDstTrack = -1;
        for (int i = 0; i < vExt.getTrackCount(); i++) {
            MediaFormat fmt = vExt.getTrackFormat(i);
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("video/")) {
                vExt.selectTrack(i);
                vSrcTrack = i;
                vDstTrack = muxer.addTrack(fmt);
                break;
            }
        }

        int aSrcTrack = -1;
        int aDstTrack = -1;
        for (int i = 0; i < aExt.getTrackCount(); i++) {
            MediaFormat fmt = aExt.getTrackFormat(i);
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("audio/")) {
                aExt.selectTrack(i);
                aSrcTrack = i;
                aDstTrack = muxer.addTrack(fmt);
                break;
            }
        }

        if (vSrcTrack < 0 || aSrcTrack < 0) {
            vExt.release();
            aExt.release();
            muxer.release();
            throw new IllegalStateException("Missing compatible video/audio tracks for MediaMuxer.");
        }

        muxer.start();
        if (startUs > 0) {
            vExt.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            aExt.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        }

        ByteBuffer buffer = ByteBuffer.allocate(512 * 1024);
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

        while (true) {
            int track = vExt.getSampleTrackIndex();
            if (track < 0) break;
            long pts = vExt.getSampleTime();
            if (endUs > 0 && pts > endUs) break;
            int sz = vExt.readSampleData(buffer, 0);
            if (sz < 0) break;
            info.offset = 0;
            info.size = sz;
            info.presentationTimeUs = pts;
            info.flags = ((vExt.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
            muxer.writeSampleData(vDstTrack, buffer, info);
            vExt.advance();
        }

        while (true) {
            int track = aExt.getSampleTrackIndex();
            if (track < 0) break;
            long pts = aExt.getSampleTime();
            if (endUs > 0 && pts > endUs) break;
            int sz = aExt.readSampleData(buffer, 0);
            if (sz < 0) break;
            info.offset = 0;
            info.size = sz;
            info.presentationTimeUs = pts;
            info.flags = ((aExt.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
            muxer.writeSampleData(aDstTrack, buffer, info);
            aExt.advance();
        }

        muxer.stop();
        muxer.release();
        vExt.release();
        aExt.release();
    }

    private void runDirectHttpDownload(String jobUuid, String url, String mediaType, String targetFormat,
                                       String title, String trimStart, String trimEnd, JobFlags flags) {
        executor.submit(() -> {
            File partFile = new File(getTempDir(), jobUuid + ".part");
            HttpURLConnection conn = null;
            try {
                long existing = partFile.exists() ? partFile.length() : 0L;
                conn = openSafeConnection(url, "GET", existing);
                int code = conn.getResponseCode();
                if (code >= 400 && code != 416) {
                    throw new IllegalStateException("HTTP error " + code);
                }
                boolean append = (existing > 0 && code == 206);
                if (!append) existing = 0;

                long remaining = conn.getContentLengthLong();
                Long totalBytes = remaining > 0 ? (existing + remaining) : null;
                long downloaded = existing;

                emitProgress(jobUuid, "downloading", 0.0, downloaded, totalBytes, 0.0, null, "Downloading directly on phone...", null, null);

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile, append)) {
                    byte[] buf = new byte[65536];
                    long winStart = System.nanoTime();
                    long winBytes = 0;
                    long lastEmit = 0;
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (flags.cancelled.get()) {
                            partFile.delete();
                            emitProgress(jobUuid, "cancelled", 0.0, downloaded, totalBytes, 0.0, null, "Cancelled", null, null);
                            return;
                        }
                        if (flags.paused.get()) {
                            double pct = totalBytes != null && totalBytes > 0 ? (downloaded * 100.0 / totalBytes) : 0.0;
                            emitProgress(jobUuid, "paused", pct, downloaded, totalBytes, 0.0, null, "Paused on device", null, null);
                            return;
                        }
                        out.write(buf, 0, read);
                        downloaded += read;
                        winBytes += read;

                        long now = System.nanoTime();
                        double elapsedSec = (now - winStart) / 1_000_000_000.0;
                        double speed = elapsedSec > 0.2 ? (winBytes / elapsedSec) : 0.0;
                        if (elapsedSec >= 1.0) {
                            winStart = now;
                            winBytes = 0;
                        }
                        if (now - lastEmit > 350_000_000L) {
                            lastEmit = now;
                            double pct = totalBytes != null && totalBytes > 0 ? Math.min(90.0, (downloaded * 90.0 / totalBytes)) : 25.0;
                            Integer eta = (totalBytes != null && speed > 0) ? (int) ((totalBytes - downloaded) / speed) : null;
                            emitProgress(jobUuid, "downloading", pct, downloaded, totalBytes, speed, eta, "Downloading on device...", null, null);
                        }
                    }
                }

                validateMagicBytes(partFile);

                String finalExt = targetFormat.toLowerCase(Locale.ROOT);
                if ("jpeg".equals(finalExt)) finalExt = "jpg";
                String srcExt = guessExt(url, conn.getContentType());

                File finalFile;
                if ("image".equals(mediaType)) {
                    finalFile = new File(getMediaDir(), jobUuid + "." + finalExt);
                    if (!finalExt.equals(srcExt) && ("jpg".equals(finalExt) || "png".equals(finalExt) || "webp".equals(finalExt))) {
                        Bitmap bmp = android.graphics.BitmapFactory.decodeFile(partFile.getAbsolutePath());
                        if (bmp != null) {
                            Bitmap.CompressFormat cf = "png".equals(finalExt)
                                ? Bitmap.CompressFormat.PNG
                                : "webp".equals(finalExt)
                                    ? (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? Bitmap.CompressFormat.WEBP_LOSSY : Bitmap.CompressFormat.WEBP)
                                    : Bitmap.CompressFormat.JPEG;
                            try (FileOutputStream ios = new FileOutputStream(finalFile)) {
                                bmp.compress(cf, 92, ios);
                            }
                            bmp.recycle();
                            partFile.delete();
                        } else if (!partFile.renameTo(finalFile)) {
                            copyFile(partFile, finalFile);
                            partFile.delete();
                        }
                    } else if (!partFile.renameTo(finalFile)) {
                        copyFile(partFile, finalFile);
                        partFile.delete();
                    }
                } else {
                    boolean needsTrim = (trimStart != null && !trimStart.trim().isEmpty()) || (trimEnd != null && !trimEnd.trim().isEmpty());
                    boolean needsAudioExtract = "audio".equals(mediaType) && !srcExt.equals(finalExt);
                    if (needsAudioExtract && !finalExt.equals("m4a")) {
                        finalExt = "m4a";
                    }

                    finalFile = new File(getMediaDir(), jobUuid + "." + finalExt);
                    if (needsTrim || needsAudioExtract) {
                        emitProgress(jobUuid, "converting", 92.0, downloaded, totalBytes, 0.0, null, "Processing with Android MediaExtractor/Muxer...", null, null);
                        remuxOrTrimWithMediaMuxer(partFile, finalFile, "audio".equals(mediaType), trimStart, trimEnd);
                        partFile.delete();
                    } else {
                        if (!partFile.renameTo(finalFile)) {
                            copyFile(partFile, finalFile);
                            partFile.delete();
                        }
                    }
                }

                JSObject result = finalizeMediaMetadata(jobUuid, finalFile, title, finalExt, mediaType);
                if ("image".equals(mediaType)) {
                    exportImageToPublicPictures(finalFile, result.getString("display_filename"));
                } else {
                    exportToPublicDownloads(finalFile, result.getString("display_filename"));
                }
                emitProgress(jobUuid, "completed", 100.0, finalFile.length(), finalFile.length(), 0.0, 0, "Saved on phone", null, result);
            } catch (Exception e) {
                partFile.delete();
                emitProgress(jobUuid, "failed", 0.0, 0L, null, 0.0, null, "Failed", e.getMessage() != null ? e.getMessage() : "Download error", null);
            } finally {
                if (conn != null) conn.disconnect();
                activeJobs.remove(jobUuid);
            }
        });
    }

    @PluginMethod
    public void convertLocalFile(PluginCall call) {
        String jobUuid = call.getString("job_uuid");
        String sourceFilename = call.getString("source_filename");
        String mediaType = call.getString("media_type", "audio");
        String targetFormat = call.getString("target_format", "m4a");
        String title = call.getString("title", "Converted Media");
        String trimStart = call.getString("trim_start", "");
        String trimEnd = call.getString("trim_end", "");
        Integer targetHeight = call.getInt("target_height");
        Integer compressionCrf = call.getInt("compression_crf");

        if (jobUuid == null || sourceFilename == null) {
            call.reject("Missing job_uuid or source_filename.");
            return;
        }

        File src = safeMediaFile(sourceFilename);
        if (!src.exists()) {
            call.reject("Source file not found on device.");
            return;
        }

        JSObject accepted = new JSObject();
        accepted.put("job_uuid", jobUuid);
        accepted.put("status", "converting");
        call.resolve(accepted);

        executor.submit(() -> {
            try {
                emitProgress(jobUuid, "converting", 15.0, 0L, src.length(), 0.0, null, "Processing on device with Android FFmpeg...", null, null);
                String fmt = targetFormat.toLowerCase(Locale.ROOT);

                if ("jpg".equals(fmt)) {
                    File outFile = new File(getMediaDir(), jobUuid + ".jpg");
                    long frameUs = Math.max(0L, parseTimestampUs(trimStart));
                    MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                    try {
                        mmr.setDataSource(src.getAbsolutePath());
                        Bitmap bmp = mmr.getFrameAtTime(frameUs > 0 ? frameUs : 1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                        if (bmp == null) bmp = mmr.getFrameAtTime(0L);
                        if (bmp == null) throw new IllegalStateException("Could not decode frame from video.");
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            bmp.compress(Bitmap.CompressFormat.JPEG, 92, fos);
                        }
                        bmp.recycle();
                    } finally {
                        try { mmr.release(); } catch (Exception ignored) {}
                    }
                    JSObject result = new JSObject();
                    result.put("stored_filename", outFile.getName());
                    result.put("display_filename", sanitizeFilename(title, "frame") + ".jpg");
                    result.put("mime_type", "image/jpeg");
                    result.put("file_size_bytes", outFile.length());
                    result.put("thumbnail_filename", outFile.getName());
                    result.put("scan_status", "on_device_magic_bytes_clean");
                    result.put("title", title + " (Frame)");
                    exportToPublicDownloads(outFile, result.getString("display_filename"));
                    emitProgress(jobUuid, "completed", 100.0, outFile.length(), outFile.length(), 0.0, 0, "Frame extracted", null, result);
                    return;
                }

                if ("gif".equals(fmt)) {
                    File outFile = new File(getMediaDir(), jobUuid + ".gif");
                    runBundledFfmpegGif(src, outFile, trimStart, trimEnd);
                    JSObject result = new JSObject();
                    result.put("stored_filename", outFile.getName());
                    result.put("display_filename", sanitizeFilename(title, "clip") + ".gif");
                    result.put("mime_type", "image/gif");
                    result.put("file_size_bytes", outFile.length());
                    result.put("scan_status", "on_device_magic_bytes_clean");
                    result.put("title", title + " (GIF)");
                    exportToPublicDownloads(outFile, result.getString("display_filename"));
                    emitProgress(jobUuid, "completed", 100.0, outFile.length(), outFile.length(), 0.0, 0, "GIF saved on phone", null, result);
                    return;
                }

                boolean wantsCompress = "video".equals(mediaType) && (targetHeight != null || compressionCrf != null);
                String outExt = "audio".equals(mediaType) ? "m4a" : ("webm".equals(fmt) ? "mp4" : fmt);
                File outFile = new File(getMediaDir(), jobUuid + "." + outExt);

                if (wantsCompress) {
                    runBundledFfmpegVideoProcess(src, outFile, targetHeight, compressionCrf, null, trimStart, trimEnd);
                } else {
                    remuxOrTrimWithMediaMuxer(src, outFile, "audio".equals(mediaType), trimStart, trimEnd);
                }

                JSObject result = finalizeMediaMetadata(jobUuid, outFile, title + (wantsCompress ? " (Compressed)" : " (Clip/Local)"), outExt, mediaType);
                exportToPublicDownloads(outFile, result.getString("display_filename"));
                emitProgress(jobUuid, "completed", 100.0, outFile.length(), outFile.length(), 0.0, 0, "Saved on phone", null, result);
            } catch (Exception e) {
                emitProgress(jobUuid, "failed", 0.0, 0L, null, 0.0, null, "Conversion failed", e.getMessage(), null);
            }
        });
    }

    @PluginMethod
    public void pauseDownload(PluginCall call) {
        String jobUuid = call.getString("job_uuid");
        if (jobUuid != null && activeJobs.containsKey(jobUuid)) {
            activeJobs.get(jobUuid).paused.set(true);
        }
        call.resolve();
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        String jobUuid = call.getString("job_uuid");
        if (jobUuid != null && activeJobs.containsKey(jobUuid)) {
            activeJobs.get(jobUuid).cancelled.set(true);
        }
        if (jobUuid != null) {
            try {
                YoutubeDL.getInstance().destroyProcessById(jobUuid);
            } catch (Exception ignored) {
            }
            cleanupTempFiles(jobUuid);
        }
        call.resolve();
    }

    @PluginMethod
    public void getFileUri(PluginCall call) {
        String stored = call.getString("stored_filename");
        if (stored == null) {
            call.reject("stored_filename required");
            return;
        }
        File f = safeMediaFile(stored);
        if (!f.exists()) {
            call.reject("File not found");
            return;
        }
        JSObject res = new JSObject();
        res.put("path", f.getAbsolutePath());
        res.put("uri", Uri.fromFile(f).toString());
        call.resolve(res);
    }

    @PluginMethod
    public void probeLocalFile(PluginCall call) {
        String stored = call.getString("stored_filename");
        if (stored == null) {
            call.reject("stored_filename required");
            return;
        }
        File f = safeMediaFile(stored);
        if (!f.exists()) {
            call.reject("File not found");
            return;
        }
        try {
            MediaExtractor extractor = new MediaExtractor();
            extractor.setDataSource(f.getAbsolutePath());
            int count = extractor.getTrackCount();
            JSArray streams = new JSArray();
            long maxDurUs = 0;
            for (int i = 0; i < count; i++) {
                MediaFormat fmt = extractor.getTrackFormat(i);
                String mime = fmt.getString(MediaFormat.KEY_MIME);
                JSObject st = new JSObject();
                st.put("codec_type", mime != null && mime.startsWith("video/") ? "video" : "audio");
                st.put("codec_name", mime);
                if (fmt.containsKey(MediaFormat.KEY_WIDTH)) st.put("width", fmt.getInteger(MediaFormat.KEY_WIDTH));
                if (fmt.containsKey(MediaFormat.KEY_HEIGHT)) st.put("height", fmt.getInteger(MediaFormat.KEY_HEIGHT));
                if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) st.put("sample_rate", String.valueOf(fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)));
                if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) st.put("channels", fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                if (fmt.containsKey(MediaFormat.KEY_BIT_RATE)) st.put("bit_rate", String.valueOf(fmt.getInteger(MediaFormat.KEY_BIT_RATE)));
                if (fmt.containsKey(MediaFormat.KEY_DURATION)) maxDurUs = Math.max(maxDurUs, fmt.getLong(MediaFormat.KEY_DURATION));
                streams.put(st);
            }
            extractor.release();

            JSObject formatObj = new JSObject();
            formatObj.put("format_long_name", "On-Device Media Container (" + guessExt(f.getName(), null).toUpperCase(Locale.ROOT) + ")");
            formatObj.put("duration", maxDurUs > 0 ? String.format(Locale.US, "%.2f", maxDurUs / 1_000_000.0) : null);
            formatObj.put("bit_rate", maxDurUs > 0 ? String.valueOf((f.length() * 8_000_000L) / maxDurUs) : null);

            JSObject out = new JSObject();
            out.put("format", formatObj);
            out.put("streams", streams);
            call.resolve(out);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void shareLocalFile(PluginCall call) {
        String stored = call.getString("stored_filename");
        String displayTitle = call.getString("display_filename", null);
        String mime = call.getString("mime_type", "*/*");
        if (stored == null || stored.trim().isEmpty()) {
            call.reject("stored_filename required");
            return;
        }
        File f = safeMediaFile(stored);
        if (!f.exists()) {
            call.reject("File not found on device");
            return;
        }
        if (mime == null || mime.trim().isEmpty() || "application/octet-stream".equalsIgnoreCase(mime)) {
            String ext = guessExt(f.getName(), "");
            if ("mp3".equals(ext) || "m4a".equals(ext) || "wav".equals(ext) || "flac".equals(ext) || "opus".equals(ext)) {
                mime = "audio/*";
            } else if ("mp4".equals(ext) || "webm".equals(ext) || "mkv".equals(ext) || "mov".equals(ext)) {
                mime = "video/*";
            } else {
                mime = "*/*";
            }
        }
        try {
            Context appCtx = getContext().getApplicationContext();
            Uri uri = FileProvider.getUriForFile(appCtx, appCtx.getPackageName() + ".fileprovider", f);
            String label = (displayTitle != null && !displayTitle.trim().isEmpty()) ? displayTitle : f.getName();

            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(mime);
            sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, label);
            sendIntent.putExtra(Intent.EXTRA_TITLE, label);
            sendIntent.setClipData(ClipData.newRawUri(label, uri));
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(sendIntent, label);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            if (getActivity() != null) {
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(chooser);
                    } catch (Exception launchErr) {
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        appCtx.startActivity(chooser);
                    }
                });
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                appCtx.startActivity(chooser);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Unable to share file.");
        }
    }

    @PluginMethod
    public void deleteLocalFile(PluginCall call) {
        String stored = call.getString("stored_filename");
        String thumb = call.getString("thumbnail_filename");
        if (stored != null) {
            File f = safeMediaFile(stored);
            if (f.exists()) f.delete();
        }
        if (thumb != null) {
            File tf = safeMediaFile(thumb);
            if (tf.exists()) tf.delete();
        }
        call.resolve();
    }

    private void emitProgress(String jobUuid, String status, double progress, long dlBytes, Long totalBytes,
                              double speedBps, Integer eta, String stageMsg, String errMsg, JSObject result) {
        JSObject payload = new JSObject();
        payload.put("job_uuid", jobUuid);
        payload.put("status", status);
        payload.put("progress", Math.round(progress * 100.0) / 100.0);
        payload.put("downloaded_bytes", dlBytes);
        payload.put("total_bytes", totalBytes);
        payload.put("speed_bps", speedBps);
        payload.put("eta_seconds", eta);
        payload.put("stage_message", stageMsg);
        payload.put("error_message", errMsg);
        if (result != null) payload.put("result", result);
        notifyListeners("downloadProgress", payload);
    }

    private static void validateMagicBytes(File file) throws Exception {
        if (!file.exists() || file.length() == 0) {
            throw new IllegalStateException("Downloaded file is empty.");
        }
        byte[] hdr = new byte[4];
        try (FileInputStream fis = new FileInputStream(file)) {
            int r = fis.read(hdr);
            if (r >= 2 && hdr[0] == 'M' && hdr[1] == 'Z') {
                throw new SecurityException("Blocked executable PE binary.");
            }
            if (r >= 4 && hdr[0] == 0x7F && hdr[1] == 'E' && hdr[2] == 'L' && hdr[3] == 'F') {
                throw new SecurityException("Blocked executable ELF binary.");
            }
            if (r >= 2 && hdr[0] == '#' && hdr[1] == '!') {
                throw new SecurityException("Blocked executable script.");
            }
        }
    }

    private static long parseTimestampUs(String ts) {
        if (ts == null || ts.trim().isEmpty()) return -1L;
        String clean = ts.trim();
        if (!clean.contains(":")) {
            return (long) (Double.parseDouble(clean) * 1_000_000.0);
        }
        String[] parts = clean.split(":");
        double sec = 0;
        if (parts.length == 2) {
            sec = Double.parseDouble(parts[0]) * 60.0 + Double.parseDouble(parts[1]);
        } else if (parts.length == 3) {
            sec = Double.parseDouble(parts[0]) * 3600.0 + Double.parseDouble(parts[1]) * 60.0 + Double.parseDouble(parts[2]);
        }
        return (long) (sec * 1_000_000.0);
    }

    private static void remuxOrTrimWithMediaMuxer(File src, File dst, boolean audioOnly, String trimStart, String trimEnd) throws Exception {
        long startUs = parseTimestampUs(trimStart);
        long endUs = parseTimestampUs(trimEnd);
        if (startUs >= 0 && endUs >= 0 && endUs <= startUs) {
            throw new IllegalArgumentException("Trim end time must be greater than start time.");
        }

        MediaExtractor extractor = new MediaExtractor();
        extractor.setDataSource(src.getAbsolutePath());
        MediaMuxer muxer = new MediaMuxer(dst.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);

        List<Integer> srcTracks = new ArrayList<>();
        List<Integer> dstTracks = new ArrayList<>();
        for (int i = 0; i < extractor.getTrackCount(); i++) {
            MediaFormat fmt = extractor.getTrackFormat(i);
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (mime == null) continue;
            if (audioOnly && !mime.startsWith("audio/")) continue;
            if (mime.startsWith("video/") || mime.startsWith("audio/")) {
                extractor.selectTrack(i);
                srcTracks.add(i);
                dstTracks.add(muxer.addTrack(fmt));
            }
        }

        if (srcTracks.isEmpty()) {
            extractor.release();
            muxer.release();
            throw new IllegalStateException("No compatible media tracks found for on-device muxing.");
        }

        muxer.start();
        if (startUs > 0) {
            extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        }

        ByteBuffer buffer = ByteBuffer.allocate(512 * 1024);
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        while (true) {
            int trackIdx = extractor.getSampleTrackIndex();
            if (trackIdx < 0) break;
            int pos = srcTracks.indexOf(trackIdx);
            if (pos < 0) {
                extractor.advance();
                continue;
            }

            long sampleTime = extractor.getSampleTime();
            if (endUs > 0 && sampleTime > endUs) {
                break;
            }

            int sampleSize = extractor.readSampleData(buffer, 0);
            if (sampleSize < 0) break;

            info.offset = 0;
            info.size = sampleSize;
            info.presentationTimeUs = sampleTime;
            int sampleFlags = extractor.getSampleFlags();
            info.flags = ((sampleFlags & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
            muxer.writeSampleData(dstTracks.get(pos), buffer, info);
            extractor.advance();
        }

        muxer.stop();
        muxer.release();
        extractor.release();
    }

    private JSObject finalizeMediaMetadata(String jobUuid, File finalFile, String title, String ext, String mediaType) {
        Integer durationSec = null;
        String thumbFilename = null;
        if ("image".equals(mediaType)) {
            thumbFilename = finalFile.getName();
        } else {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(finalFile.getAbsolutePath());
                String durMs = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (durMs != null) {
                    durationSec = (int) Math.round(Double.parseDouble(durMs) / 1000.0);
                }
                if ("video".equals(mediaType)) {
                    Bitmap bmp = mmr.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (bmp == null) bmp = mmr.getFrameAtTime(0L);
                    if (bmp != null) {
                        File thumbFile = new File(getMediaDir(), jobUuid + ".jpg");
                        try (FileOutputStream tfos = new FileOutputStream(thumbFile)) {
                            bmp.compress(Bitmap.CompressFormat.JPEG, 82, tfos);
                        }
                        bmp.recycle();
                        thumbFilename = thumbFile.getName();
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
        }

        String displayBase = sanitizeFilename(title, "media");
        String mimeType = "image".equals(mediaType)
            ? ("png".equals(ext) ? "image/png" : "webp".equals(ext) ? "image/webp" : "gif".equals(ext) ? "image/gif" : "image/jpeg")
            : ("audio".equals(mediaType) ? "audio/" + ext : "video/" + ext);
        JSObject result = new JSObject();
        result.put("stored_filename", finalFile.getName());
        result.put("display_filename", displayBase + "." + ext);
        result.put("mime_type", mimeType);
        result.put("file_size_bytes", finalFile.length());
        result.put("duration_seconds", durationSec);
        result.put("thumbnail_filename", thumbFilename);
        result.put("scan_status", "on_device_magic_bytes_clean");
        result.put("title", displayBase);
        return result;
    }

    private void exportImageToPublicPictures(File src, String displayName) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            exportToPublicDownloads(src, displayName);
            return;
        }
        try {
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, displayName);
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/MediaDownloaderPro");
            Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri != null) {
                try (OutputStream out = resolver.openOutputStream(uri); FileInputStream in = new FileInputStream(src)) {
                    if (out != null) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void exportToPublicDownloads(File src, String displayName) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        try {
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, displayName);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MediaDownloaderPro");
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri != null) {
                try (OutputStream out = resolver.openOutputStream(uri); FileInputStream in = new FileInputStream(src)) {
                    if (out != null) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void copyFile(File src, File dst) throws Exception {
        try (FileInputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        }
    }

    private String requiredMediaAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "media" : "legacyStorage";
    }

    @PluginMethod
    public void hasPhoneMediaPermission(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState(requiredMediaAlias()) == PermissionState.GRANTED);
        call.resolve(res);
    }

    @PluginMethod
    public void scanPhoneMedia(PluginCall call) {
        String alias = requiredMediaAlias();
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias, call, "mediaPermsCallback");
            return;
        }
        performMediaStoreScan(call);
    }

    @PermissionCallback
    private void mediaPermsCallback(PluginCall call) {
        if (getPermissionState(requiredMediaAlias()) == PermissionState.GRANTED) {
            performMediaStoreScan(call);
        } else {
            call.reject("Media permission denied on device.");
        }
    }

    private void performMediaStoreScan(PluginCall call) {
        executor.submit(() -> {
            try {
                JSArray items = new JSArray();
                ContentResolver resolver = getContext().getContentResolver();

                // 1. Scan all audio files on the phone
                String[] audioCols = new String[]{
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.DISPLAY_NAME,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.MIME_TYPE,
                    MediaStore.Audio.Media.SIZE,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.DATA
                };
                try (Cursor c = resolver.query(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                    audioCols,
                    MediaStore.Audio.Media.DURATION + " > ?",
                    new String[]{"3000"},
                    MediaStore.Audio.Media.DATE_ADDED + " DESC"
                )) {
                    int count = 0;
                    if (c != null) {
                        while (c.moveToNext() && count < 300) {
                            long id = c.getLong(0);
                            String title = c.getString(1);
                            String disp = c.getString(2);
                            String artist = c.getString(3);
                            String mime = c.getString(4);
                            long size = c.getLong(5);
                            long durMs = c.getLong(6);
                            String path = c.getString(7);
                            if (size <= 0) continue;
                            String name = (title != null && !title.trim().isEmpty()) ? title : (disp != null ? disp : "Audio");
                            String ext = (disp != null && disp.contains(".")) ? disp.substring(disp.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT) : "mp3";
                            Uri contentUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
                            JSObject obj = new JSObject();
                            obj.put("id", (int) (-100000L - (id % 9000000L)));
                            obj.put("title", name);
                            obj.put("display_filename", disp != null ? disp : name + "." + ext);
                            obj.put("author", (artist != null && !"<unknown>".equalsIgnoreCase(artist)) ? artist : "Phone Music");
                            obj.put("mime_type", mime != null ? mime : "audio/" + ext);
                            obj.put("container", ext);
                            obj.put("media_type", "audio");
                            obj.put("file_size_bytes", size);
                            obj.put("duration_seconds", durMs > 0 ? (int) (durMs / 1000L) : null);
                            obj.put("content_uri", contentUri.toString());
                            obj.put("file_path", path);
                            items.put(obj);
                            count++;
                        }
                    }
                }

                // 2. Scan all video files on the phone
                String[] videoCols = new String[]{
                    MediaStore.Video.Media._ID,
                    MediaStore.Video.Media.TITLE,
                    MediaStore.Video.Media.DISPLAY_NAME,
                    MediaStore.Video.Media.ARTIST,
                    MediaStore.Video.Media.MIME_TYPE,
                    MediaStore.Video.Media.SIZE,
                    MediaStore.Video.Media.DURATION,
                    MediaStore.Video.Media.DATA
                };
                try (Cursor c = resolver.query(
                    MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                    videoCols,
                    MediaStore.Video.Media.DURATION + " > ?",
                    new String[]{"1000"},
                    MediaStore.Video.Media.DATE_ADDED + " DESC"
                )) {
                    int count = 0;
                    if (c != null) {
                        while (c.moveToNext() && count < 200) {
                            long id = c.getLong(0);
                            String title = c.getString(1);
                            String disp = c.getString(2);
                            String artist = c.getString(3);
                            String mime = c.getString(4);
                            long size = c.getLong(5);
                            long durMs = c.getLong(6);
                            String path = c.getString(7);
                            if (size <= 0) continue;
                            String name = (title != null && !title.trim().isEmpty()) ? title : (disp != null ? disp : "Video");
                            String ext = (disp != null && disp.contains(".")) ? disp.substring(disp.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT) : "mp4";
                            Uri contentUri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id);
                            JSObject obj = new JSObject();
                            obj.put("id", (int) (-20000000L - (id % 9000000L)));
                            obj.put("title", name);
                            obj.put("display_filename", disp != null ? disp : name + "." + ext);
                            obj.put("author", (artist != null && !"<unknown>".equalsIgnoreCase(artist)) ? artist : "Phone Video");
                            obj.put("mime_type", mime != null ? mime : "video/" + ext);
                            obj.put("container", ext);
                            obj.put("media_type", "video");
                            obj.put("file_size_bytes", size);
                            obj.put("duration_seconds", durMs > 0 ? (int) (durMs / 1000L) : null);
                            obj.put("content_uri", contentUri.toString());
                            obj.put("file_path", path);
                            items.put(obj);
                            count++;
                        }
                    }
                }

                JSObject out = new JSObject();
                out.put("items", items);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Unable to scan phone media.");
            }
        });
    }

    @PluginMethod
    public void bgPlay(PluginCall call) {
        String uri = call.getString("uri", "");
        String title = call.getString("title", "Media Downloader Pro");
        String artist = call.getString("artist", "On-Device Player");
        Integer startMsObj = call.getInt("start_ms", 0);
        Float speedObj = call.getFloat("speed", 1.0f);
        if (uri == null || uri.isEmpty()) {
            call.reject("uri is required");
            return;
        }
        Intent i = new Intent(getContext(), MediaPlaybackService.class);
        i.setAction(MediaPlaybackService.ACTION_PLAY);
        i.putExtra(MediaPlaybackService.EXTRA_URI, uri);
        i.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
        i.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
        i.putExtra(MediaPlaybackService.EXTRA_START_MS, startMsObj != null ? startMsObj.longValue() : 0L);
        i.putExtra(MediaPlaybackService.EXTRA_SPEED, speedObj != null ? speedObj : 1.0f);
        ContextCompat.startForegroundService(getContext(), i);
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") == PermissionState.PROMPT) {
            requestPermissionForAlias("notifications", call, "notifNoOpCallback");
        } else {
            call.resolve();
        }
    }

    @PermissionCallback
    private void notifNoOpCallback(PluginCall call) {
        call.resolve();
    }

    private void sendBgAction(String action, long seekMs, float speed) {
        Intent i = new Intent(getContext(), MediaPlaybackService.class);
        i.setAction(action);
        if (seekMs >= 0) i.putExtra(MediaPlaybackService.EXTRA_SEEK_MS, seekMs);
        if (speed > 0) i.putExtra(MediaPlaybackService.EXTRA_SPEED, speed);
        getContext().startService(i);
    }

    @PluginMethod
    public void bgPause(PluginCall call) {
        sendBgAction(MediaPlaybackService.ACTION_PAUSE, -1L, -1f);
        call.resolve();
    }

    @PluginMethod
    public void bgResume(PluginCall call) {
        sendBgAction(MediaPlaybackService.ACTION_RESUME, -1L, -1f);
        call.resolve();
    }

    @PluginMethod
    public void bgSeek(PluginCall call) {
        Integer ms = call.getInt("position_ms", 0);
        sendBgAction(MediaPlaybackService.ACTION_SEEK, ms != null ? ms.longValue() : 0L, -1f);
        call.resolve();
    }

    @PluginMethod
    public void bgSetSpeed(PluginCall call) {
        Float sp = call.getFloat("speed", 1.0f);
        sendBgAction(MediaPlaybackService.ACTION_SPEED, -1L, sp != null ? sp : 1.0f);
        call.resolve();
    }

    @PluginMethod
    public void bgSetEqualizer(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        float[] bands = new float[]{0f, 0f, 0f, 0f, 0f};
        try {
            JSArray arr = call.getArray("bands");
            if (arr != null) {
                for (int i = 0; i < Math.min(5, arr.length()); i++) {
                    bands[i] = (float) arr.optDouble(i, 0.0);
                }
            }
        } catch (Exception ignored) {
        }
        MediaPlaybackService.setEqualizerFromPlugin(enabled, bands);
        call.resolve();
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void getAodCapabilities(PluginCall call) {
        JSObject res = new JSObject();
        boolean nativeAodSupported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O;
        Boolean nativeAodEnabled = null;
        try {
            int val = android.provider.Settings.Secure.getInt(
                getContext().getContentResolver(),
                "doze_always_on",
                -1
            );
            if (val == 0 || val == 1) {
                nativeAodEnabled = (val == 1);
            }
        } catch (Exception ignored) {
        }
        res.put("nativeAodSupported", nativeAodSupported);
        res.put("nativeAodEnabled", nativeAodEnabled);
        res.put("hasMediaSession", true);
        res.put("inAppFallbackReady", true);
        call.resolve(res);
    }

    @PluginMethod
    public void setNativeAodWindow(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        boolean amoledDim = Boolean.TRUE.equals(call.getBoolean("amoledDim", false));
        boolean allowOnLockScreen = Boolean.TRUE.equals(call.getBoolean("allowOnLockScreen", false));
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                if (active) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.screenBrightness = (active && amoledDim)
                    ? 0.12f
                    : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                window.setAttributes(lp);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    getActivity().setShowWhenLocked(active && allowOnLockScreen);
                }
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void bgStop(PluginCall call) {
        sendBgAction(MediaPlaybackService.ACTION_STOP, -1L, -1f);
        call.resolve();
    }

    // MARK: - Bundled FFmpeg & Advanced On-Device Features

    private File getBundledFfmpegBinary() {
        String libDir = getContext().getApplicationInfo().nativeLibraryDir;
        File bin = new File(libDir, "libffmpeg.so");
        return bin;
    }

    private void execFfmpegCmd(List<String> args) throws Exception {
        ensureYtDlpReady();
        File bin = getBundledFfmpegBinary();
        if (!bin.exists()) {
            throw new IllegalStateException("Bundled Android FFmpeg binary not available.");
        }
        List<String> fullCmd = new ArrayList<>();
        fullCmd.add(bin.getAbsolutePath());
        fullCmd.add("-y");
        fullCmd.add("-hide_banner");
        fullCmd.add("-loglevel");
        fullCmd.add("error");
        fullCmd.addAll(args);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        String libDir = getContext().getApplicationInfo().nativeLibraryDir;
        String prevLd = pb.environment().get("LD_LIBRARY_PATH");
        pb.environment().put("LD_LIBRARY_PATH", prevLd != null && !prevLd.isEmpty() ? (libDir + ":" + prevLd) : libDir);
        pb.redirectErrorStream(true);
        Process p = pb.start();
        ByteArrayOutputStream logOut = new ByteArrayOutputStream();
        try (InputStream is = p.getInputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) != -1) {
                logOut.write(buf, 0, n);
            }
        }
        int code = p.waitFor();
        if (code != 0) {
            String msg = new String(logOut.toByteArray(), StandardCharsets.UTF_8).trim();
            throw new IllegalStateException(msg.isEmpty() ? ("FFmpeg failed (code " + code + ")") : msg);
        }
    }

    private void runBundledFfmpegVideoProcess(File src, File dst, Integer targetHeight, Integer crf,
                                              File burnSubFile, String trimStart, String trimEnd) throws Exception {
        List<String> args = new ArrayList<>();
        if (trimStart != null && !trimStart.trim().isEmpty()) {
            args.add("-ss");
            args.add(trimStart.trim());
        }
        if (trimEnd != null && !trimEnd.trim().isEmpty()) {
            args.add("-to");
            args.add(trimEnd.trim());
        }
        args.add("-i");
        args.add(src.getAbsolutePath());

        List<String> vf = new ArrayList<>();
        if (targetHeight != null && targetHeight >= 240 && targetHeight <= 2160) {
            vf.add("scale=-2:" + targetHeight);
        }
        if (burnSubFile != null && burnSubFile.exists()) {
            String escaped = burnSubFile.getAbsolutePath().replace("\\", "/").replace(":", "\\:").replace("'", "\\'");
            vf.add("subtitles='" + escaped + "'");
        }
        if (!vf.isEmpty()) {
            args.add("-vf");
            args.add(String.join(",", vf));
        }

        args.add("-c:v");
        args.add("libx264");
        args.add("-preset");
        args.add("veryfast");
        args.add("-crf");
        args.add(String.valueOf(crf != null ? Math.max(18, Math.min(36, crf)) : 24));
        args.add("-c:a");
        args.add("aac");
        args.add("-b:a");
        args.add("160k");
        args.add("-movflags");
        args.add("+faststart");
        args.add(dst.getAbsolutePath());
        execFfmpegCmd(args);
    }

    private void runBundledFfmpegGif(File src, File dst, String trimStart, String trimEnd) throws Exception {
        List<String> args = new ArrayList<>();
        if (trimStart != null && !trimStart.trim().isEmpty()) {
            args.add("-ss");
            args.add(trimStart.trim());
        } else {
            args.add("-ss");
            args.add("0");
        }
        if (trimEnd != null && !trimEnd.trim().isEmpty()) {
            args.add("-to");
            args.add(trimEnd.trim());
        } else {
            args.add("-t");
            args.add("8");
        }
        args.add("-i");
        args.add(src.getAbsolutePath());
        args.add("-vf");
        args.add("fps=12,scale=480:-1:flags=lanczos");
        args.add(dst.getAbsolutePath());
        execFfmpegCmd(args);
    }

    @PluginMethod
    public void consumeSharedUrl(PluginCall call) {
        String u = pendingSharedUrl;
        pendingSharedUrl = null;
        JSObject res = new JSObject();
        res.put("url", u);
        call.resolve(res);
    }

    @PluginMethod
    public void isWifiConnected(PluginCall call) {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        boolean wifi = false;
        boolean connected = false;
        String netType = "none";
        if (cm != null) {
            Network net = cm.getActiveNetwork();
            if (net != null) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                if (caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                    connected = true;
                    if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                        wifi = true;
                        netType = "wifi";
                    } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                        netType = "cellular";
                    } else {
                        netType = "other";
                    }
                }
            }
        }
        JSObject res = new JSObject();
        res.put("wifi", wifi);
        res.put("connected", connected);
        res.put("network_type", netType);
        call.resolve(res);
    }

    @PluginMethod
    public void updateLocalTags(PluginCall call) {
        String storedFilename = call.getString("stored_filename");
        String title = call.getString("title", "");
        String author = call.getString("author", "");
        String album = call.getString("album", "");
        if (storedFilename == null || title.trim().isEmpty()) {
            call.reject("stored_filename and title are required.");
            return;
        }
        File src = safeMediaFile(storedFilename);
        if (!src.exists()) {
            call.reject("File not found.");
            return;
        }
        executor.submit(() -> {
            String ext = guessExt(src.getName(), null);
            File tmp = new File(src.getParentFile(), "tagtmp_" + src.getName());
            try {
                List<String> args = Arrays.asList(
                    "-i", src.getAbsolutePath(),
                    "-map", "0",
                    "-c", "copy",
                    "-metadata", "title=" + title.trim(),
                    "-metadata", "artist=" + author.trim(),
                    "-metadata", "album=" + album.trim(),
                    tmp.getAbsolutePath()
                );
                execFfmpegCmd(args);
                if (tmp.exists() && tmp.length() > 0) {
                    if (!tmp.renameTo(src)) {
                        copyFile(tmp, src);
                        tmp.delete();
                    }
                }
                JSObject res = new JSObject();
                res.put("file_size_bytes", src.length());
                call.resolve(res);
            } catch (Exception e) {
                if (tmp.exists()) tmp.delete();
                JSObject res = new JSObject();
                res.put("file_size_bytes", src.length());
                res.put("warning", e.getMessage());
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void saveToPhoneGallery(PluginCall call) {
        String storedFilename = call.getString("stored_filename");
        String displayName = call.getString("display_filename", storedFilename);
        String mediaType = call.getString("media_type", "video");
        if (storedFilename == null) {
            call.reject("Missing stored_filename.");
            return;
        }
        File src = safeMediaFile(storedFilename);
        if (!src.exists()) {
            call.reject("File not found on device.");
            return;
        }
        executor.submit(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues values = new ContentValues();
                    Uri collection;
                    String ext = guessExt(src.getName(), null);
                    if ("jpg".equals(ext) || "jpeg".equals(ext) || "png".equals(ext) || "webp".equals(ext) || "gif".equals(ext) || "image".equals(mediaType)) {
                        values.put(MediaStore.Images.Media.DISPLAY_NAME, displayName);
                        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/MediaDownloaderPro");
                        collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    } else if ("audio".equals(mediaType)) {
                        values.put(MediaStore.Audio.Media.DISPLAY_NAME, displayName);
                        values.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/MediaDownloaderPro");
                        collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    } else {
                        values.put(MediaStore.Video.Media.DISPLAY_NAME, displayName);
                        values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/MediaDownloaderPro");
                        collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    }
                    Uri itemUri = resolver.insert(collection, values);
                    if (itemUri == null) throw new IllegalStateException("MediaStore insert failed.");
                    try (OutputStream out = resolver.openOutputStream(itemUri); FileInputStream in = new FileInputStream(src)) {
                        if (out == null) throw new IllegalStateException("Cannot open gallery stream.");
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                    }
                } else {
                    exportToPublicDownloads(src, displayName);
                }
                JSObject res = new JSObject();
                res.put("saved", true);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Gallery export failed.");
            }
        });
    }

    private String getDeviceLanIp() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                for (Network net : cm.getAllNetworks()) {
                    NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                    if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                        LinkProperties lp = cm.getLinkProperties(net);
                        if (lp != null) {
                            for (LinkAddress la : lp.getLinkAddresses()) {
                                InetAddress addr = la.getAddress();
                                if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                                    String ip = addr.getHostAddress();
                                    if (ip != null && !ip.startsWith("127.")) {
                                        return ip;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        String bestIp = null;
        int bestScore = -1;
        try {
            java.util.Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (!nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                String name = nif.getName() != null ? nif.getName().toLowerCase(Locale.ROOT) : "";
                if (name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("rmnet") || name.startsWith("ccmni")) {
                    continue;
                }
                java.util.Enumeration<InetAddress> addrs = nif.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip == null) continue;
                        int score = 0;
                        if (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan")) score += 50;
                        else if (name.startsWith("eth")) score += 20;
                        if (ip.startsWith("192.168.")) score += 40;
                        else if (ip.startsWith("172.")) score += 25;
                        else if (ip.startsWith("10.") && !"10.0.2.15".equals(ip)) score += 15;
                        else if ("10.0.2.15".equals(ip)) score += 5;
                        if (score > bestScore) {
                            bestScore = score;
                            bestIp = ip;
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
        return bestIp != null ? bestIp : "127.0.0.1";
    }

    private void closeQrServerInternal() {
        qrAllowedToken = null;
        qrAllowedFile = null;
        if (qrServerSocket != null) {
            try { qrServerSocket.close(); } catch (Exception ignored) {}
            qrServerSocket = null;
        }
        if (qrServerThread != null) {
            qrServerThread.interrupt();
            qrServerThread = null;
        }
    }

    @PluginMethod
    public void startQrShareServer(PluginCall call) {
        String storedFilename = call.getString("stored_filename");
        String displayName = call.getString("display_filename", storedFilename);
        String mimeType = call.getString("mime_type", "application/octet-stream");
        if (storedFilename == null) {
            call.reject("Missing stored_filename.");
            return;
        }
        File targetFile = safeMediaFile(storedFilename);
        if (!targetFile.exists()) {
            call.reject("File not found.");
            return;
        }

        try {
            closeQrServerInternal();
            String token = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            ServerSocket ss = new ServerSocket(0);
            int port = ss.getLocalPort();
            String ip = getDeviceLanIp();

            qrServerSocket = ss;
            qrAllowedToken = token;
            qrAllowedFile = targetFile;

            Thread t = new Thread(() -> {
                while (!ss.isClosed()) {
                    try {
                        Socket sock = ss.accept();
                        executor.submit(() -> handleQrHttpClient(sock, token, targetFile, displayName, mimeType));
                    } catch (Exception e) {
                        break;
                    }
                }
            }, "MDP-QR-Share");
            t.setDaemon(true);
            t.start();
            qrServerThread = t;

            String ext = guessExt(targetFile.getName(), "");
            String extSuffix = ext.isEmpty() ? "" : ("." + ext.replaceAll("[^a-zA-Z0-9]", ""));
            String shareUrl = "http://" + ip + ":" + port + "/d/" + token + extSuffix;
            JSObject out = new JSObject();
            out.put("url", shareUrl);
            out.put("ip", ip);
            out.put("port", port);
            call.resolve(out);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Unable to start QR share server.");
        }
    }

    private void handleQrHttpClient(Socket sock, String token, File file, String displayName, String mimeType) {
        try (Socket s = sock) {
            s.setSoTimeout(30000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII));
            OutputStream rawOut = s.getOutputStream();

            String reqLine = reader.readLine();
            if (reqLine == null || (!reqLine.startsWith("GET ") && !reqLine.startsWith("HEAD "))) return;
            String[] parts = reqLine.split(" ");
            String reqPath = parts.length >= 2 ? parts[1] : "";
            int qIdx = reqPath.indexOf('?');
            if (qIdx >= 0) reqPath = reqPath.substring(0, qIdx);

            boolean validPath = reqPath.startsWith("/d/" + token) || reqPath.startsWith("/" + token + "/");
            if (!validPath) {
                rawOut.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                rawOut.flush();
                return;
            }

            String rangeHeader = null;
            while (true) {
                String hdr = reader.readLine();
                if (hdr == null || hdr.isEmpty()) break;
                if (hdr.toLowerCase(Locale.ROOT).startsWith("range:")) {
                    rangeHeader = hdr.substring(6).trim();
                }
            }

            long totalLen = file.length();
            long start = 0;
            long end = Math.max(0, totalLen - 1);
            boolean isPartial = false;

            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && totalLen > 0) {
                String spec = rangeHeader.substring(6).split(",")[0].trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sPart = spec.substring(0, dash).trim();
                    String ePart = spec.substring(dash + 1).trim();
                    try {
                        if (sPart.isEmpty() && !ePart.isEmpty()) {
                            long suffix = Long.parseLong(ePart);
                            start = Math.max(0, totalLen - suffix);
                        } else if (!sPart.isEmpty()) {
                            start = Long.parseLong(sPart);
                            if (!ePart.isEmpty()) {
                                end = Math.min(totalLen - 1, Long.parseLong(ePart));
                            }
                        }
                        if (start <= end && start < totalLen) {
                            isPartial = true;
                        }
                    } catch (NumberFormatException ignored) {
                        start = 0;
                        end = totalLen - 1;
                    }
                }
            }

            long contentLen = totalLen == 0 ? 0 : (end - start + 1);
            String rawDisp = (displayName != null && !displayName.trim().isEmpty()) ? displayName.trim() : file.getName();
            String asciiDisp = rawDisp.replaceAll("[^a-zA-Z0-9._-]", "_");
            if (asciiDisp.isEmpty()) asciiDisp = "media." + guessExt(file.getName(), "bin");
            String utf8Encoded = java.net.URLEncoder.encode(rawDisp, "UTF-8").replace("+", "%20");

            StringBuilder sb = new StringBuilder();
            sb.append(isPartial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            sb.append("Content-Type: ").append(mimeType != null ? mimeType : "application/octet-stream").append("\r\n");
            sb.append("Accept-Ranges: bytes\r\n");
            sb.append("Content-Length: ").append(contentLen).append("\r\n");
            if (isPartial) {
                sb.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(totalLen).append("\r\n");
            }
            sb.append("Content-Disposition: attachment; filename=\"").append(asciiDisp)
              .append("\"; filename*=UTF-8''").append(utf8Encoded).append("\r\n");
            sb.append("Cache-Control: no-store\r\n");
            sb.append("Connection: close\r\n\r\n");

            rawOut.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
            if (reqLine.startsWith("GET ") && contentLen > 0) {
                try (java.io.RandomAccessFile raf = new java.io.RandomAccessFile(file, "r")) {
                    raf.seek(start);
                    byte[] buf = new byte[65536];
                    long remaining = contentLen;
                    while (remaining > 0) {
                        int toRead = (int) Math.min(buf.length, remaining);
                        int n = raf.read(buf, 0, toRead);
                        if (n == -1) break;
                        rawOut.write(buf, 0, n);
                        remaining -= n;
                    }
                }
            }
            rawOut.flush();
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void stopQrShareServer(PluginCall call) {
        closeQrServerInternal();
        call.resolve();
    }

    @PluginMethod
    public void setSystemBarsTheme(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", true));
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                int barColor = Color.parseColor(dark ? "#050505" : "#fafafa");
                window.setStatusBarColor(barColor);
                window.setNavigationBarColor(barColor);
                WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(window, window.getDecorView());
                if (ctrl != null) {
                    ctrl.setAppearanceLightStatusBars(!dark);
                    ctrl.setAppearanceLightNavigationBars(!dark);
                }
                View root = getActivity().findViewById(android.R.id.content);
                if (root != null) {
                    root.setBackgroundColor(barColor);
                }
            } catch (Exception ignored) {
            }
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        closeQrServerInternal();
        super.handleOnDestroy();
    }
}
