package com.mediadownloader.pro;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.audiofx.Equalizer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

import java.io.File;

public class MediaPlaybackService extends Service {

    public static final String ACTION_PLAY = "com.mediadownloader.pro.action.PLAY";
    public static final String ACTION_PAUSE = "com.mediadownloader.pro.action.PAUSE";
    public static final String ACTION_RESUME = "com.mediadownloader.pro.action.RESUME";
    public static final String ACTION_TOGGLE = "com.mediadownloader.pro.action.TOGGLE";
    public static final String ACTION_NEXT = "com.mediadownloader.pro.action.NEXT";
    public static final String ACTION_PREV = "com.mediadownloader.pro.action.PREV";
    public static final String ACTION_SEEK = "com.mediadownloader.pro.action.SEEK";
    public static final String ACTION_SPEED = "com.mediadownloader.pro.action.SPEED";
    public static final String ACTION_EQUALIZER = "com.mediadownloader.pro.action.EQUALIZER";
    public static final String ACTION_STOP = "com.mediadownloader.pro.action.STOP";

    public static final String EXTRA_URI = "uri";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_START_MS = "start_ms";
    public static final String EXTRA_SEEK_MS = "seek_ms";
    public static final String EXTRA_SPEED = "speed";
    public static final String EXTRA_EQ_ENABLED = "eq_enabled";
    public static final String EXTRA_EQ_BANDS = "eq_bands";

    private static final String CHANNEL_ID = "mdp_media_playback";
    private static final int NOTIFICATION_ID = 4102;

    public interface PlaybackCallback {
        void onStateUpdate(boolean isPlaying, double currentSec, double durationSec, boolean ended, String action);
    }

    private static volatile PlaybackCallback callback;
    private static volatile boolean playingFlag = false;
    private static volatile long lastPositionMs = 0L;
    private static volatile String lastTitleStatic = "Media Downloader Pro";
    private static volatile String lastArtistStatic = "On-Device Player";

    public static void setCallback(PlaybackCallback cb) {
        callback = cb;
    }

    public static boolean isPlayingNow() {
        return playingFlag;
    }

    public static long getLastPositionMs() {
        return lastPositionMs;
    }

    public static String getCurrentTitleStatic() {
        return lastTitleStatic;
    }

    public static String getCurrentArtistStatic() {
        return lastArtistStatic;
    }

    private static volatile MediaPlaybackService activeInstance = null;
    private static volatile boolean eqEnabledFlag = false;
    private static final float[] eqBandDbs = new float[]{0f, 0f, 0f, 0f, 0f};

    public static void setEqualizerFromPlugin(boolean enabled, float[] bands) {
        eqEnabledFlag = enabled;
        if (bands != null) {
            for (int k = 0; k < Math.min(5, bands.length); k++) {
                eqBandDbs[k] = bands[k];
            }
        }
        MediaPlaybackService inst = activeInstance;
        if (inst != null) {
            inst.handler.post(inst::applyEqualizerInternal);
        }
    }

    private MediaPlayer mediaPlayer;
    private Equalizer audioEqualizer;
    private AudioManager audioManager;
    private MediaSessionCompat mediaSession;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String currentTitle = "Media Downloader Pro";
    private String currentArtist = "On-Device Player";
    private String currentUriStr = "";
    private Bitmap currentArtwork = null;
    private float currentSpeed = 1.0f;
    private boolean isPrepared = false;
    private long pendingSeekMs = 0L;

    private final AudioManager.OnAudioFocusChangeListener focusListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            pauseInternal();
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            if (mediaPlayer != null && isPrepared && !mediaPlayer.isPlaying()) {
                mediaPlayer.setVolume(1.0f, 1.0f);
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (mediaPlayer != null && isPrepared) {
                mediaPlayer.setVolume(0.25f, 0.25f);
            }
        }
    };

    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            if (mediaPlayer != null && isPrepared) {
                try {
                    boolean playing = mediaPlayer.isPlaying();
                    playingFlag = playing;
                    long pos = mediaPlayer.getCurrentPosition();
                    long dur = Math.max(0, mediaPlayer.getDuration());
                    lastPositionMs = pos;
                    emit(playing, pos / 1000.0, dur / 1000.0, false, null);
                } catch (Exception ignored) {
                }
            }
            handler.postDelayed(this, 450);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        initMediaSession();
        activeInstance = this;
        createNotificationChannel();
        handler.post(tickRunnable);
    }

    private void initMediaSession() {
        mediaSession = new MediaSessionCompat(this, "MdpMediaSession");
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent sessionActivityPi = PendingIntent.getActivity(
            this,
            11,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        mediaSession.setSessionActivity(sessionActivityPi);
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                resumeInternal();
            }

            @Override
            public void onPause() {
                pauseInternal();
            }

            @Override
            public void onSkipToNext() {
                emit(playingFlag, lastPositionMs / 1000.0, getSafeDurationSec(), false, "next");
            }

            @Override
            public void onSkipToPrevious() {
                emit(playingFlag, lastPositionMs / 1000.0, getSafeDurationSec(), false, "prev");
            }

            @Override
            public void onStop() {
                stopPlaybackAndService();
            }

            @Override
            public void onSeekTo(long pos) {
                if (mediaPlayer != null && isPrepared) {
                    mediaPlayer.seekTo((int) Math.max(0L, pos));
                    lastPositionMs = Math.max(0L, pos);
                    updateForegroundNotification(mediaPlayer.isPlaying());
                    emit(mediaPlayer.isPlaying(), pos / 1000.0, getSafeDurationSec(), false, null);
                }
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        switch (action) {
            case ACTION_PLAY: {
                String uriStr = intent.getStringExtra(EXTRA_URI);
                String t = intent.getStringExtra(EXTRA_TITLE);
                String a = intent.getStringExtra(EXTRA_ARTIST);
                long startMs = intent.getLongExtra(EXTRA_START_MS, 0L);
                float speed = intent.getFloatExtra(EXTRA_SPEED, 1.0f);
                if (t != null && !t.isEmpty()) currentTitle = t;
                if (a != null && !a.isEmpty()) currentArtist = a;
                lastTitleStatic = currentTitle;
                lastArtistStatic = currentArtist;
                currentSpeed = speed > 0 ? speed : 1.0f;
                if (uriStr != null && !uriStr.isEmpty()) {
                    startPlaying(uriStr, startMs);
                }
                break;
            }
            case ACTION_PAUSE:
                pauseInternal();
                break;
            case ACTION_RESUME:
                resumeInternal();
                break;
            case ACTION_TOGGLE:
                if (mediaPlayer == null) {
                    updateForegroundNotification(false);
                    stopSelf();
                } else if (isPrepared && mediaPlayer.isPlaying()) {
                    pauseInternal();
                } else {
                    resumeInternal();
                }
                break;
            case ACTION_NEXT:
                if (mediaPlayer == null) {
                    updateForegroundNotification(false);
                    stopSelf();
                } else {
                    updateForegroundNotification(playingFlag);
                }
                emit(playingFlag, lastPositionMs / 1000.0, getSafeDurationSec(), false, "next");
                break;
            case ACTION_PREV:
                if (mediaPlayer == null) {
                    updateForegroundNotification(false);
                    stopSelf();
                } else {
                    updateForegroundNotification(playingFlag);
                }
                emit(playingFlag, lastPositionMs / 1000.0, getSafeDurationSec(), false, "prev");
                break;
            case ACTION_SEEK: {
                long seekMs = intent.getLongExtra(EXTRA_SEEK_MS, 0L);
                if (mediaPlayer != null && isPrepared) {
                    mediaPlayer.seekTo((int) Math.max(0, seekMs));
                    lastPositionMs = seekMs;
                    syncMediaSessionState(mediaPlayer.isPlaying());
                    emit(mediaPlayer.isPlaying(), seekMs / 1000.0, getSafeDurationSec(), false, null);
                }
                break;
            }
            case ACTION_SPEED: {
                float speed = intent.getFloatExtra(EXTRA_SPEED, 1.0f);
                currentSpeed = speed > 0 ? speed : 1.0f;
                applySpeed();
                break;
            }
            case ACTION_EQUALIZER: {
                eqEnabledFlag = intent.getBooleanExtra(EXTRA_EQ_ENABLED, false);
                float[] incoming = intent.getFloatArrayExtra(EXTRA_EQ_BANDS);
                if (incoming != null) {
                    for (int k = 0; k < Math.min(5, incoming.length); k++) {
                        eqBandDbs[k] = incoming[k];
                    }
                }
                applyEqualizerInternal();
                break;
            }
            case ACTION_STOP:
                stopPlaybackAndService();
                break;
        }
        return START_NOT_STICKY;
    }

    private void startPlaying(String uriStr, long startMs) {
        releasePlayer();
        pendingSeekMs = Math.max(0, startMs);
        currentUriStr = uriStr;
        currentArtwork = createStudioArtworkBitmap(currentTitle);
        loadArtworkAsync(uriStr, currentTitle);

        if (audioManager != null) {
            audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        }

        mediaPlayer = new MediaPlayer();
        mediaPlayer.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
        mediaPlayer.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build());

        mediaPlayer.setOnPreparedListener(mp -> {
            isPrepared = true;
            if (pendingSeekMs > 0) {
                mp.seekTo((int) pendingSeekMs);
            }
            setupEqualizer(mp.getAudioSessionId());
            applySpeed();
            mp.start();
            playingFlag = true;
            lastPositionMs = mp.getCurrentPosition();
            updateForegroundNotification(true);
            emit(true, mp.getCurrentPosition() / 1000.0, Math.max(0, mp.getDuration()) / 1000.0, false, null);
        });

        mediaPlayer.setOnCompletionListener(mp -> {
            playingFlag = false;
            lastPositionMs = 0L;
            updateForegroundNotification(false);
            emit(false, 0.0, Math.max(0, mp.getDuration()) / 1000.0, true, null);
        });

        mediaPlayer.setOnErrorListener((mp, what, extra) -> {
            playingFlag = false;
            isPrepared = false;
            updateForegroundNotification(false);
            emit(false, 0.0, 0.0, false, "error");
            return true;
        });

        try {
            if (uriStr.startsWith("/")) {
                mediaPlayer.setDataSource(getApplicationContext(), Uri.fromFile(new File(uriStr)));
            } else {
                mediaPlayer.setDataSource(getApplicationContext(), Uri.parse(uriStr));
            }
            updateForegroundNotification(true);
            mediaPlayer.prepareAsync();
        } catch (Exception e) {
            playingFlag = false;
            emit(false, 0.0, 0.0, false, "error");
        }
    }

    private void pauseInternal() {
        if (mediaPlayer != null && isPrepared && mediaPlayer.isPlaying()) {
            mediaPlayer.pause();
            lastPositionMs = mediaPlayer.getCurrentPosition();
        }
        playingFlag = false;
        updateForegroundNotification(false);
        emit(false, lastPositionMs / 1000.0, getSafeDurationSec(), false, null);
    }

    private void resumeInternal() {
        if (mediaPlayer != null && isPrepared && !mediaPlayer.isPlaying()) {
            if (audioManager != null) {
                audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
            }
            mediaPlayer.start();
            playingFlag = true;
            updateForegroundNotification(true);
            emit(true, mediaPlayer.getCurrentPosition() / 1000.0, getSafeDurationSec(), false, null);
        }
    }

    private void applySpeed() {
        if (mediaPlayer != null && isPrepared && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                boolean wasPlaying = mediaPlayer.isPlaying();
                PlaybackParams params = mediaPlayer.getPlaybackParams();
                params.setSpeed(currentSpeed);
                mediaPlayer.setPlaybackParams(params);
                if (!wasPlaying && mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                }
            } catch (Exception ignored) {
            }
        }
    }

    private double getSafeDurationSec() {
        if (mediaPlayer == null || !isPrepared) return 0.0;
        try {
            return Math.max(0, mediaPlayer.getDuration()) / 1000.0;
        } catch (Exception e) {
            return 0.0;
        }
    }

    private void setupEqualizer(int sessionId) {
        releaseEqualizer();
        try {
            audioEqualizer = new Equalizer(0, sessionId);
            applyEqualizerInternal();
        } catch (Exception ignored) {
            audioEqualizer = null;
        }
    }

    private void applyEqualizerInternal() {
        if (audioEqualizer == null) return;
        try {
            audioEqualizer.setEnabled(eqEnabledFlag);
            if (!eqEnabledFlag) return;
            short numBands = audioEqualizer.getNumberOfBands();
            short[] range = audioEqualizer.getBandLevelRange();
            int minMb = range != null && range.length >= 2 ? range[0] : -1200;
            int maxMb = range != null && range.length >= 2 ? range[1] : 1200;
            int[] targetHz = new int[]{60, 230, 910, 3600, 14000};
            for (short b = 0; b < numBands; b++) {
                int centerHz = audioEqualizer.getCenterFreq(b) / 1000;
                int closestIdx = 0;
                int bestDist = Math.abs(centerHz - targetHz[0]);
                for (int k = 1; k < targetHz.length; k++) {
                    int dist = Math.abs(centerHz - targetHz[k]);
                    if (dist < bestDist) {
                        bestDist = dist;
                        closestIdx = k;
                    }
                }
                int mb = Math.round(eqBandDbs[closestIdx] * 100f);
                short clamped = (short) Math.max(minMb, Math.min(maxMb, mb));
                audioEqualizer.setBandLevel(b, clamped);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseEqualizer() {
        if (audioEqualizer != null) {
            try {
                audioEqualizer.release();
            } catch (Exception ignored) {
            }
            audioEqualizer = null;
        }
    }

    private void stopPlaybackAndService() {
        releasePlayer();
        playingFlag = false;
        lastPositionMs = 0L;
        MediaWidgetProvider.updateAllWidgets(this, currentTitle, currentArtist, false);
        emit(false, 0.0, 0.0, false, "stop");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    private void releasePlayer() {
        isPrepared = false;
        releaseEqualizer();
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
                mediaPlayer.release();
            } catch (Exception ignored) {
            }
            mediaPlayer = null;
        }
    }

    private void emit(boolean isPlaying, double currentSec, double durationSec, boolean ended, String action) {
        PlaybackCallback cb = callback;
        if (cb != null) {
            cb.onStateUpdate(isPlaying, currentSec, durationSec, ended, action);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Media Playback",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Background music & audio playback controls");
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private void syncMediaSessionState(boolean isPlaying) {
        if (mediaSession == null) return;
        long durMs = 0L;
        long posMs = lastPositionMs;
        if (mediaPlayer != null && isPrepared) {
            try {
                durMs = Math.max(0L, mediaPlayer.getDuration());
                posMs = Math.max(0L, mediaPlayer.getCurrentPosition());
            } catch (Exception ignored) {}
        }

        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "Media Downloader Pro")
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durMs);
        if (currentArtwork != null && !currentArtwork.isRecycled()) {
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, currentArtwork);
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, currentArtwork);
        }
        mediaSession.setMetadata(meta.build());

        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_STOP;
        int state = isPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED;
        mediaSession.setPlaybackState(
            new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(state, posMs, isPlaying ? currentSpeed : 0.0f)
                .build()
        );
    }

    private void loadArtworkAsync(String uriStr, String titleSnapshot) {
        new Thread(() -> {
            Bitmap extracted = null;
            MediaMetadataRetriever retriever = new MediaMetadataRetriever();
            try {
                if (uriStr.startsWith("/")) {
                    retriever.setDataSource(uriStr);
                } else if (!uriStr.startsWith("http://") && !uriStr.startsWith("https://")) {
                    retriever.setDataSource(getApplicationContext(), Uri.parse(uriStr));
                }
                byte[] embedded = retriever.getEmbeddedPicture();
                if (embedded != null && embedded.length > 0) {
                    Bitmap raw = BitmapFactory.decodeByteArray(embedded, 0, embedded.length);
                    extracted = scaleCenterCropBitmap(raw, 512);
                } else {
                    Bitmap frame = retriever.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame != null) {
                        extracted = scaleCenterCropBitmap(frame, 512);
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try { retriever.release(); } catch (Exception ignored) {}
            }

            if (extracted == null) {
                extracted = createStudioArtworkBitmap(titleSnapshot);
            }
            Bitmap finalArt = extracted;
            handler.post(() -> {
                if (uriStr.equals(currentUriStr)) {
                    currentArtwork = finalArt;
                    updateForegroundNotification(playingFlag);
                }
            });
        }, "MDP-Notif-Art").start();
    }

    private static Bitmap scaleCenterCropBitmap(Bitmap src, int size) {
        if (src == null) return null;
        int w = src.getWidth();
        int h = src.getHeight();
        if (w <= 0 || h <= 0) return null;
        int crop = Math.min(w, h);
        int x = (w - crop) / 2;
        int y = (h - crop) / 2;
        Bitmap sq = Bitmap.createBitmap(src, x, y, crop, crop);
        if (crop == size) return sq;
        return Bitmap.createScaledBitmap(sq, size, size, true);
    }

    private static Bitmap createStudioArtworkBitmap(String title) {
        int s = 512;
        Bitmap bmp = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);

        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setShader(new LinearGradient(0, 0, s, s, Color.parseColor("#0A0A0C"), Color.parseColor("#1C1C22"), Shader.TileMode.CLAMP));
        c.drawRect(0, 0, s, s, bgPaint);

        // Minimalist monochrome studio vinyl / glass rings
        Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        ringPaint.setStyle(Paint.Style.STROKE);
        for (int r = 110; r <= 220; r += 26) {
            ringPaint.setColor(Color.argb(38, 255, 255, 255));
            ringPaint.setStrokeWidth(2f);
            c.drawCircle(s / 2f, s / 2f, r, ringPaint);
        }

        // Glass frosted center disc
        Paint glassPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        glassPaint.setColor(Color.argb(26, 255, 255, 255));
        c.drawCircle(s / 2f, s / 2f, 94f, glassPaint);
        ringPaint.setColor(Color.argb(120, 255, 255, 255));
        ringPaint.setStrokeWidth(3f);
        c.drawCircle(s / 2f, s / 2f, 94f, ringPaint);

        // Minimalist equalizer bars inside disc
        Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        barPaint.setColor(Color.WHITE);
        float[] heights = {34f, 64f, 88f, 52f, 38f};
        float startX = s / 2f - 44f;
        for (int i = 0; i < heights.length; i++) {
            float left = startX + i * 20f;
            float halfH = heights[i] / 2f;
            RectF rect = new RectF(left, s / 2f - halfH, left + 10f, s / 2f + halfH);
            c.drawRoundRect(rect, 5f, 5f, barPaint);
        }

        // Subtle watermark label at bottom
        Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        textPaint.setColor(Color.argb(135, 255, 255, 255));
        textPaint.setTextSize(22f);
        textPaint.setTextAlign(Paint.Align.CENTER);
        textPaint.setLetterSpacing(0.18f);
        c.drawText("MDP STUDIO", s / 2f, s - 42f, textPaint);
        return bmp;
    }

    private PendingIntent actionIntent(String action, int reqCode) {
        Intent i = new Intent(this, MediaPlaybackService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, reqCode, i, flags);
    }

    private void updateForegroundNotification(boolean isPlaying) {
        syncMediaSessionState(isPlaying);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            10,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent stopPi = actionIntent(ACTION_STOP, 4);
        MediaStyle mediaStyle = new MediaStyle()
            .setShowActionsInCompactView(0, 1, 2)
            .setShowCancelButton(true)
            .setCancelButtonIntent(stopPi);
        if (mediaSession != null) {
            mediaStyle.setMediaSession(mediaSession.getSessionToken());
        }

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notif_brand)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText("MDP Studio")
            .setLargeIcon(currentArtwork)
            .setContentIntent(contentPi)
            .setDeleteIntent(stopPi)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setColor(0xFF0A0A0A)
            .setColorized(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(R.drawable.ic_media_prev, "Prev", actionIntent(ACTION_PREV, 1))
            .addAction(
                isPlaying ? R.drawable.ic_media_pause : R.drawable.ic_media_play,
                isPlaying ? "Pause" : "Play",
                actionIntent(ACTION_TOGGLE, 2)
            )
            .addAction(R.drawable.ic_media_next, "Next", actionIntent(ACTION_NEXT, 3))
            .addAction(R.drawable.ic_media_close, "Stop", stopPi)
            .setStyle(mediaStyle);

        Notification notif = b.build();
        MediaWidgetProvider.updateAllWidgets(this, currentTitle, currentArtist, isPlaying);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        handler.removeCallbacks(tickRunnable);
        releasePlayer();
        playingFlag = false;
        MediaWidgetProvider.updateAllWidgets(this, currentTitle, currentArtist, false);
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (audioManager != null) {
            audioManager.abandonAudioFocus(focusListener);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
