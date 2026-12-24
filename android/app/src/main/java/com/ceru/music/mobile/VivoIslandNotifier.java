package com.ceru.music.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * OriginOS 6 SuperX / 原子岛 best-effort card.
 *
 * <p>vivo's official atomic notification is gated by an application + scene
 * whitelist. Only post the local SuperX Bundle when getSceneStatus confirms
 * the scene is granted. Unauthorized builds skip the extra high-importance
 * notification (and clear stale copies) so the normal MediaStyle notification
 * keeps owning play/pause/next controls.</p>
 */
final class VivoIslandNotifier {
    private static final String TAG = "CeruVivoIsland";
    private static final String CHANNEL_ID = "ceru_vivo_island";
    private static final String SYSTEM_TAG = "VIVO_SUPERX_TAG";
    private static final int NOTIFICATION_ID = 2303;
    private static final String SCENE = "TRAIN";
    private static final long MIN_INTERVAL_MS = 10_000L;

    private final Context context;
    private final NotificationManager manager;
    private String lastLine = "";
    private String lastSong = "";
    private long lastAt = 0;
    private int changedRecord = 0;
    private int newNode = 0;
    private boolean posted = false;
    private boolean sceneGranted = false;

    VivoIslandNotifier(Context context) {
        this.context = context.getApplicationContext();
        this.manager = (NotificationManager) this.context.getSystemService(Context.NOTIFICATION_SERVICE);
        createChannel();
        registerScene();
    }

    static boolean isSupported() {
        String brand = Build.BRAND == null ? "" : Build.BRAND.toLowerCase(Locale.ROOT);
        String manufacturer = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase(Locale.ROOT);
        return Build.VERSION.SDK_INT >= 35
                && (brand.contains("vivo") || brand.contains("iqoo") || manufacturer.contains("vivo"));
    }

    private void createChannel() {
        if (manager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "vivo 原子岛",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    /**
     * Scenes are normally allocated by vivo. This mirrors the community
     * self-registration probe; failure is expected on retail whitelist builds.
     */
    private void registerScene() {
        if (manager == null) return;
        try {
            Method method = NotificationManager.class.getMethod(
                    "setSuperXInfosSceneList",
                    List.class, List.class, List.class, List.class
            );
            ArrayList<String> scenes = new ArrayList<>();
            scenes.add(SCENE);
            ArrayList<String> enabled = new ArrayList<>();
            enabled.add("true");
            ArrayList<String> packages = new ArrayList<>();
            packages.add(context.getPackageName());
            ArrayList<String> allowed = new ArrayList<>();
            allowed.add("true");
            method.invoke(manager, scenes, enabled, packages, allowed);
            MediaPlaybackService.recordDiagnostic("vivo", "scene register requested: " + SCENE);
        } catch (Throwable error) {
            MediaPlaybackService.recordDiagnostic("vivo", "scene register unavailable: " + error);
        }
        sceneGranted = false;
        boolean resolved = false;
        // Prefer the official 2-parameter signature. Older probes used a
        // 3-parameter overload that does not exist on retail OriginOS builds;
        // keep it only as a compatibility fallback and log which one matched.
        try {
            Method status = NotificationManager.class.getMethod(
                    "getSceneStatus", String.class, String.class
            );
            Object value = status.invoke(manager, context.getPackageName(), SCENE);
            sceneGranted = Boolean.TRUE.equals(value);
            resolved = true;
            MediaPlaybackService.recordDiagnostic("vivo",
                    "getSceneStatus(String,String) hit scene=" + SCENE + " status=" + value);
        } catch (Throwable twoParamError) {
            MediaPlaybackService.recordDiagnostic("vivo",
                    "getSceneStatus(String,String) unavailable: " + twoParamError);
        }
        if (!resolved) {
            try {
                Method status = NotificationManager.class.getMethod(
                        "getSceneStatus", String.class, String.class, int.class
                );
                Object value = status.invoke(manager, context.getPackageName(), SCENE, 0);
                sceneGranted = Boolean.TRUE.equals(value);
                resolved = true;
                MediaPlaybackService.recordDiagnostic("vivo",
                        "getSceneStatus(String,String,int) fallback hit scene=" + SCENE + " status=" + value);
            } catch (Throwable threeParamError) {
                MediaPlaybackService.recordDiagnostic("vivo",
                        "getSceneStatus unavailable (no 2/3-arg signature): " + threeParamError);
            }
        }
        if (!resolved) sceneGranted = false;
        if (!sceneGranted) {
            MediaPlaybackService.recordDiagnostic("vivo", "island skipped: scene not granted");
            try {
                manager.cancel(SYSTEM_TAG, NOTIFICATION_ID);
            } catch (Throwable ignored) {
            }
        }
    }

    void update(
            String line,
            String title,
            String artist,
            Bitmap artwork,
            boolean playing,
            long position,
            long duration
    ) {
        if (manager == null || !isSupported() || !sceneGranted) return;
        String safeLine = line == null ? "" : line.trim();
        String song = title == null ? "" : title.trim();
        String singer = artist == null ? "" : artist.trim();
        String songKey = song + "|" + singer;
        long now = System.currentTimeMillis();
        boolean lineChanged = !safeLine.equals(lastLine);
        boolean songChanged = !songKey.equals(lastSong);
        if (!songChanged && !lineChanged && now - lastAt < MIN_INTERVAL_MS) return;
        if (!songChanged && now - lastAt < MIN_INTERVAL_MS) return;
        lastLine = safeLine;
        lastSong = songKey;
        lastAt = now;

        String text = safeLine.isEmpty() ? (singer.isEmpty() ? "正在播放" : singer) : safeLine;
        Icon icon = icon(artwork);
        PendingIntent click = contentIntent();
        Bundle base = new Bundle();
        base.putParcelable("notification.superx.baseInfos.icon", icon);
        base.putCharSequence("notification.superx.baseInfos.title", song.isEmpty() ? "澜音" : song);
        base.putCharSequence("notification.superx.baseInfos.content", text);

        Bundle capsule = new Bundle();
        capsule.putInt("notification.superx.capsule.state", 1);
        capsule.putParcelable("notification.superx.capsule.icon", icon);
        capsule.putCharSequence("notification.superx.capsule.content", text);

        Bundle infos = new Bundle();
        infos.putString("notification.superx.infos.describe", song.isEmpty() ? "澜音" : song);
        infos.putString("notification.superx.infos.coreInfo", text);
        infos.putParcelable("notification.superx.infos.image", icon);

        Bundle shortInfos = new Bundle();
        shortInfos.putString("notification.superx.shortInfos.describeShort", song.isEmpty() ? "澜音" : song);
        shortInfos.putString("notification.superx.shortInfos.coreInfoShort", text);
        shortInfos.putParcelable("notification.superx.shortInfos.image", icon);

        Bundle left = new Bundle();
        left.putParcelable("island.superx.leftInfo.icon", icon);
        left.putString("island.superx.leftInfo.content", song.isEmpty() ? "澜音" : song);
        Bundle right = new Bundle();
        right.putString("island.superx.rightInfo.capsuleContent", text);
        right.putInt("island.superx.rightInfo.capsuleBgColor", 0xFF1C4432);
        Bundle island = new Bundle();
        island.putInt("island.superx.leftTemplate", 1);
        island.putInt("island.superx.rightTemplate", 6);
        island.putBundle("island.superx.leftInfo", left);
        island.putBundle("island.superx.rightInfo", right);
        island.putBoolean("island.superx.forceShow", true);
        island.putParcelable("island.superx.clickResp", click);

        Bundle extras = new Bundle();
        extras.putInt("notification.superx.operation", 0);
        extras.putBoolean("notification.superx.showNotify", false);
        extras.putInt("notification.superx.template", 1);
        extras.putString("notification.superx.scene", SCENE);
        extras.putInt("notification.superx.changedRecord", ++changedRecord);
        extras.putInt("notification.superx.newNode", ++newNode);
        extras.putInt("notification.superx.displays", 0x111);
        extras.putBoolean("notification.superx.sound", false);
        extras.putBoolean("notification.superx.dismissWhenKill", true);
        extras.putParcelable("notification.superx.clickResp", click);
        extras.putBundle("notification.superx.baseInfos", base);
        extras.putBundle("notification.superx.capsule", capsule);
        extras.putBundle("notification.superx.infos", infos);
        extras.putBundle("notification.superx.shortInfos", shortInfos);
        extras.putBundle("notification.superx.island", island);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
        builder.setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(song.isEmpty() ? "澜音" : song)
                .setContentText(text)
                .setContentIntent(click)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setShowWhen(false);
        if (artwork != null) builder.setLargeIcon(artwork);
        builder.addAction(new Notification.Action.Builder(
                Icon.createWithResource(context, R.drawable.ic_media_previous),
                "上一首",
                serviceIntent(MediaPlaybackService.ACTION_PREVIOUS, 31)
        ).build());
        builder.addAction(new Notification.Action.Builder(
                Icon.createWithResource(context, playing ? R.drawable.ic_media_pause : R.drawable.ic_media_play),
                playing ? "暂停" : "播放",
                serviceIntent(MediaPlaybackService.ACTION_TOGGLE, 32)
        ).build());
        builder.addAction(new Notification.Action.Builder(
                Icon.createWithResource(context, R.drawable.ic_media_next),
                "下一首",
                serviceIntent(MediaPlaybackService.ACTION_NEXT, 33)
        ).build());
        builder.addExtras(extras);
        try {
            manager.notify(SYSTEM_TAG, NOTIFICATION_ID, builder.build());
            posted = true;
        } catch (Throwable error) {
            MediaPlaybackService.recordDiagnostic("vivo", "island post failed: " + error);
        }
    }

    void hide() {
        if (manager == null || !posted) return;
        try {
            Bundle extras = new Bundle();
            extras.putInt("notification.superx.operation", 2);
            extras.putString("notification.superx.scene", SCENE);
            extras.putInt("notification.superx.changedRecord", Integer.MAX_VALUE);
            extras.putBoolean("notification.superx.showNotify", false);
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(context, CHANNEL_ID)
                    : new Notification.Builder(context);
            builder.setSmallIcon(R.drawable.ic_stat_music).addExtras(extras);
            manager.notify(SYSTEM_TAG, NOTIFICATION_ID, builder.build());
        } catch (Throwable ignored) {
        }
        try {
            manager.cancel(SYSTEM_TAG, NOTIFICATION_ID);
        } catch (Throwable ignored) {
        }
        posted = false;
        lastLine = "";
        lastSong = "";
        lastAt = 0;
    }

    private PendingIntent contentIntent() {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
                context, 23, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private PendingIntent serviceIntent(String action, int requestCode) {
        Intent intent = new Intent(context, MediaPlaybackService.class).setAction(action);
        return PendingIntent.getService(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private Icon icon(Bitmap artwork) {
        Bitmap rounded = artwork == null ? null : roundRect(artwork);
        if (rounded != null) return Icon.createWithBitmap(rounded);
        return Icon.createWithResource(context, R.drawable.ic_stat_music);
    }

    private Bitmap roundRect(Bitmap source) {
        try {
            int size = 128;
            int w = source.getWidth();
            int h = source.getHeight();
            if (w <= 0 || h <= 0) return null;
            int crop = Math.min(w, h);
            int x = (w - crop) / 2;
            int y = (h - crop) / 2;
            Bitmap output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(output);
            float radius = size / 4f;
            Paint mask = new Paint(Paint.ANTI_ALIAS_FLAG);
            canvas.drawRoundRect(new RectF(0, 0, size, size), radius, radius, mask);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setFilterBitmap(true);
            paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            canvas.drawBitmap(source, new Rect(x, y, x + crop, y + crop), new Rect(0, 0, size, size), paint);
            return output;
        } catch (Throwable ignored) {
            return null;
        }
    }
}
