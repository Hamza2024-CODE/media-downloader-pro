package com.mediadownloader.pro;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.RemoteViews;

public class MediaWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateWidgets(
            context,
            appWidgetManager,
            appWidgetIds,
            MediaPlaybackService.getCurrentTitleStatic(),
            MediaPlaybackService.getCurrentArtistStatic(),
            MediaPlaybackService.isPlayingNow()
        );
    }

    public static void updateAllWidgets(Context context, String title, String artist, boolean isPlaying) {
        if (context == null) return;
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, MediaWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids != null && ids.length > 0) {
                updateWidgets(context, mgr, ids, title, artist, isPlaying);
            }
        } catch (Exception ignored) {
        }
    }

    private static PendingIntent buildServicePendingIntent(Context ctx, String action, int reqCode) {
        Intent i = new Intent(ctx, MediaPlaybackService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(ctx, reqCode, i, flags);
        }
        return PendingIntent.getService(ctx, reqCode, i, flags);
    }

    private static void updateWidgets(
        Context ctx,
        AppWidgetManager mgr,
        int[] ids,
        String title,
        String artist,
        boolean isPlaying
    ) {
        String safeTitle = (title != null && !title.trim().isEmpty()) ? title : "Media Downloader Pro";
        String safeArtist = (artist != null && !artist.trim().isEmpty())
            ? artist
            : "Tap to open audio, Quran & music";

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
            ctx,
            50,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevPi = buildServicePendingIntent(ctx, MediaPlaybackService.ACTION_PREV, 51);
        PendingIntent togglePi = buildServicePendingIntent(ctx, MediaPlaybackService.ACTION_TOGGLE, 52);
        PendingIntent nextPi = buildServicePendingIntent(ctx, MediaPlaybackService.ACTION_NEXT, 53);

        for (int appWidgetId : ids) {
            RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_media_player);
            views.setTextViewText(R.id.widget_title, safeTitle);
            views.setTextViewText(R.id.widget_artist, safeArtist);
            views.setImageViewResource(
                R.id.widget_btn_toggle,
                isPlaying ? R.drawable.ic_media_pause : R.drawable.ic_media_play
            );
            views.setOnClickPendingIntent(R.id.widget_root, openPi);
            views.setOnClickPendingIntent(R.id.widget_text_area, openPi);
            views.setOnClickPendingIntent(R.id.widget_artwork, openPi);
            views.setOnClickPendingIntent(R.id.widget_btn_prev, prevPi);
            views.setOnClickPendingIntent(R.id.widget_btn_toggle, togglePi);
            views.setOnClickPendingIntent(R.id.widget_btn_next, nextPi);
            mgr.updateAppWidget(appWidgetId, views);
        }
    }
}
