package com.ceru.music.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaDescription;
import android.media.Rating;
import android.media.browse.MediaBrowser;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.service.media.MediaBrowserService;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.util.LruCache;

import io.github.proify.lyricon.lyric.model.LyricWord;
import io.github.proify.lyricon.lyric.model.RichLyricLine;
import io.github.proify.lyricon.lyric.model.Song;
import io.github.proify.lyricon.lyric.model.extensions.ExtensionsKt;
import io.github.proify.lyricon.provider.LyriconFactory;
import io.github.proify.lyricon.provider.LyriconProvider;
import io.github.proify.lyricon.provider.ProviderInfo;
import io.github.proify.lyricon.provider.RemotePlayer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackService extends MediaBrowserService {
    public static final String ACTION_START = "com.ceru.music.mobile.action.START";
    public static final String ACTION_UPDATE = "com.ceru.music.mobile.action.UPDATE";
    public static final String ACTION_PROGRESS = "com.ceru.music.mobile.action.PROGRESS";
    public static final String ACTION_SEEK = "com.ceru.music.mobile.action.SEEK";
    public static final String ACTION_LYRICS = "com.ceru.music.mobile.action.LYRICS";
    public static final String ACTION_STOP = "com.ceru.music.mobile.action.STOP";
    public static final String ACTION_TOGGLE = "com.ceru.music.mobile.action.TOGGLE";
    public static final String ACTION_PREVIOUS = "com.ceru.music.mobile.action.PREVIOUS";
    public static final String ACTION_NEXT = "com.ceru.music.mobile.action.NEXT";
    public static final String ACTION_LIBRARY = "com.ceru.music.mobile.action.LIBRARY";

    private static final String CHANNEL_ID = "ceru_music_playback";
    private static final int NOTIFICATION_ID = 2301;
    /** vivo OriginOS 原子随身听 / 锁屏音乐卡协议。 */
    private static final String VIVO_SUPPORT_EVENT = "vivomusicmix.media.metadata.support_event";
    private static final String VIVO_EXTRA_ACTION = "vivomusicmix.meida.extra.key.action";
    private static final String VIVO_EXTRA_LYRIC = "vivomusicmix.extra.key.lyric";
    private static final String VIVO_EXTRA_MEDIA_ID = "vivomusicmix.extra.key.meidia_id";
    private static final String VIVO_ACTION_LRC = "vivomusicmix.extra.lrc_change";
    private static final String VIVO_FRAME = "ceru.vivo.frame";
    private static final String VIVO_ROOT_ID = "ceru_root";
    private static final String VIVO_CURRENT_LIST = "vivomusicmix_current_list";
    private static final String VIVO_FAVORITE_LIST = "vivomusicmix_favorite_list";
    private static final String VIVO_LOCAL_LIST = "vivomusicmix_local_list";
    private static final String VIVO_EMPTY_MEDIA_ID = "vivomusicmix:empty";
    private static final String VIVO_KEY_PAGE = "vivomusicmix_key_media_page";
    private static final String VIVO_KEY_HAS_MORE = "vivomusicmix_key_has_more";
    private static final String VIVO_LOOP_MODE_KEY = "vivomusicmix.media.metadata.LOOP_MODE";
    private static final String VIVO_ACTION_PLAY_MODE = "vivomusicmix.media.action.PLAY_MODE";
    private static final String VIVO_SERVICE_ACTION = "com.vivo.musicwidgetmix.support.service";
    private static final String BROWSER_SERVICE_ACTION = "android.media.browse.MediaBrowserService";
    private static final long VIVO_LYRIC_RESEND_MS = 25_000L;
    private static final int VIVO_PAGE_SIZE = 50;
    private static final int VIVO_MAX_LIBRARY_ITEMS = 500;
    /** 播放控制 / 信息 / 封面 / 歌词 / seek / 收藏 / 循环 / 当前列表 / 收藏列表 / 本地列表。 */
    private static final long VIVO_SUPPORT_EVENTS = 4095L;
    /**
     * Lyricon 位置刷新节拍，以及读取间隔。
     * 必须跟 ProviderConstants.DEFAULT_POSITION_UPDATE_INTERVAL（41ms）对齐：
     * 中心服务靠这个间隔读位置来推进逐字变色和滚动动画，500ms 会让歌词一格一格跳。
     */
    private static final long LYRICON_TICK_MS = 41L;
    /** 进度跳变超过这个值就当作主动 seek，避免中心服务平滑追进度造成滞后。 */
    private static final long LYRICON_SEEK_JUMP_MS = 2000L;
    private static final int MAX_ARTWORK_BYTES = 16 * 1024 * 1024;
    private static final int MAX_ARTWORK_SIZE = 1024;
    private static final String ARTWORK_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

    private static final LruCache<String, Bitmap> ARTWORK_CACHE =
            new LruCache<String, Bitmap>(8 * 1024 * 1024) {
                @Override
                protected int sizeOf(String key, Bitmap value) {
                    return value.getByteCount();
                }
            };

    public interface ActionListener {
        void onAction(String action);
    }

    private static final class LyricLineData {
        final long start;
        final long end;
        final String text;
        final String translation;
        /** 逐字时间；为空表示只有整行时间（无法逐字变色）。 */
        final List<LyricWord> words;

        LyricLineData(long start, long end, String text, String translation) {
            this(start, end, text, translation, null);
        }

        LyricLineData(long start, long end, String text, String translation, List<LyricWord> words) {
            this.start = start;
            this.end = end;
            this.text = text;
            this.translation = translation;
            this.words = words == null ? Collections.emptyList() : words;
        }
    }

    /** Immutable entry in the vivo current/favorite list snapshot pushed from JS. */
    private static final class VivoLibraryItem {
        final String key;
        final String title;
        final String artist;
        final String album;
        final String artwork;
        final long durationMs;

        VivoLibraryItem(String key, String title, String artist, String album, String artwork, long durationMs) {
            this.key = key;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.artwork = artwork;
            this.durationMs = durationMs;
        }
    }

    private static ActionListener actionListener;
    /** Lyrics can arrive before the foreground service starts; apply them then. */
    private static String pendingLyrics;

    /** Small native breadcrumb buffer exposed through the BackgroundAudio plugin. */
    private static final int MAX_DIAGNOSTICS = 300;
    private static final ArrayDeque<String> DIAGNOSTICS = new ArrayDeque<>();
    private static final Object DIAGNOSTICS_LOCK = new Object();
    private static final SimpleDateFormat DIAGNOSTICS_TIME =
            new SimpleDateFormat("HH:mm:ss.SSS", Locale.US);

    static void recordDiagnostic(String area, String message) {
        synchronized (DIAGNOSTICS_LOCK) {
            DIAGNOSTICS.addLast(DIAGNOSTICS_TIME.format(new Date()) + " | " + area + " | " + message);
            while (DIAGNOSTICS.size() > MAX_DIAGNOSTICS) DIAGNOSTICS.removeFirst();
        }
    }

    /** Snapshot of native lyric/playback diagnostics, oldest first. */
    public static String[] diagnosticsSnapshot() {
        synchronized (DIAGNOSTICS_LOCK) {
            return DIAGNOSTICS.toArray(new String[0]);
        }
    }

    public static void setActionListener(ActionListener listener) {
        actionListener = listener;
    }

    private MediaSession mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private String title = "澜音";
    private String artist = "";
    private String album = "";
    private String mediaId = "";
    private String artworkUrl = "";
    private String colorOsLyric;
    private boolean lyricsEnabled = true;
    private boolean lyricsTranslation = true;
    /**
     * 岛歌词兼容：有些系统岛/车机不读 Lyricon，只认媒体信息里的标题。
     * 打开后把当前歌词行写进标题，歌名挪到专辑位。
     */
    private boolean islandCompat = false;
    /** 上一次写进媒体标题的歌词行，用来避免每帧都重建通知。 */
    private String islandLine = "";
    /** 岛歌词那张实时更新通知；媒体卡片仍归 NOTIFICATION_ID 所有。 */
    private IslandLyricNotifier islandNotifier;
    private VivoIslandNotifier vivoIslandNotifier;
    private LyriconProvider lyriconProvider;
    private long lyricGeneration = 0;
    /** 上一次成功同步给 Lyricon 的播放状态与位置。 */
    private Boolean lyriconPlaying;
    private long lyriconPosition = -1;
    private long lastLyriconDiagnosticAt = 0;
    private final List<LyricLineData> lyricLines = new ArrayList<>();
    private Bitmap artwork;
    private String loadingArtworkUrl = "";
    private boolean playing = false;
    private boolean pauseOnNoisy = true;
    private boolean mixWithOthers = true;
    private boolean focusHeld = false;
    private long focusRequestedAt = 0;
    private boolean foregroundStarted = false;
    private long position = 0;
    private long positionBaseRealtime = 0;
    private long duration = 0;
    /** JS progress reports; a stalled media clock stops changing this position. */
    private long lastProgressReportAt = 0;
    private long lastProgressReportPosition = -1;
    private long lastStallNoticeAt = 0;
    private long lastVivoPublishAt = 0;
    private int vivoFrame = 0;
    private final Object vivoLock = new Object();
    private final List<VivoLibraryItem> vivoQueue = new ArrayList<>();
    private final List<VivoLibraryItem> vivoFavorites = new ArrayList<>();
    private int vivoLoopMode = 1;
    private boolean vivoFavorite = false;
    private String vivoSnapshotCurrentKey = "";
    private int vivoSnapshotCurrentIndex = -1;
    private boolean vivoExtrasValid = false;
    private String vivoLastExtrasMediaId = "";
    private String vivoLastExtrasLyric = "";
    private int vivoLastExtrasLoopMode = -1;
    private static final long STALL_TIMEOUT_MS = 60_000L;
    private static final long STALL_NOTICE_INTERVAL_MS = 120_000L;
    /** 当前曲目标识：换歌时进度必须重置，不能被「stale progress」守卫吞掉。 */
    private String songKey = "";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

    /** Mixing is the safe default. Early focus losses are ignored because some
     * OEMs/WebView sessions report a loss immediately after requesting focus. */
    private final AudioManager.OnAudioFocusChangeListener audioFocusListener = change -> {
        if (mixWithOthers) return;
        long elapsed = SystemClock.elapsedRealtime() - focusRequestedAt;
        if (elapsed < 2500) {
            recordDiagnostic("audioFocus", "ignore early loss " + change);
            return;
        }
        if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            recordDiagnostic("audioFocus", "duck " + change);
            return;
        }
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            focusHeld = false;
            recordDiagnostic("audioFocus", "lost " + change + ", pause");
            if (playing) emit("pause");
        }
    };

    /** Wired/Bluetooth audio disconnected: pause when the user enabled it. */
    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())
                    && pauseOnNoisy && playing) {
                emit("pause");
            }
        }
    };

    private final Runnable progressTicker = new Runnable() {
        @Override
        public void run() {
            if (!playing) return;
            long now = SystemClock.elapsedRealtime();
            if (lastProgressReportAt > 0 && now - lastProgressReportAt >= STALL_TIMEOUT_MS
                    && now - lastStallNoticeAt >= STALL_NOTICE_INTERVAL_MS) {
                lastStallNoticeAt = now;
                recordDiagnostic("stall", "no progress for " + (now - lastProgressReportAt) + "ms");
                // The WebView may be timer-throttled in the background; ask it to
                // verify the media clock and switch sources only if it really stopped.
                emit("stalled");
            }
            // lrc_change is an event: resend only as a 25s fallback for late
            // connections; content changes are published immediately.
            if (lyricsEnabled && !lyricLines.isEmpty()
                    && now - lastVivoPublishAt >= VIVO_LYRIC_RESEND_MS) {
                publishVivoExtras(true);
            }
            refreshVivoIsland();
            updatePlaybackState();
            mainHandler.postDelayed(this, 1000);
        }
    };

    /**
     * Lyricon 需要比通知栏更高频的位置更新。这里只写共享内存，
     * 不走通知/MediaSession，成本很低。
     */
    private final Runnable lyricTicker = new Runnable() {
        @Override
        public void run() {
            if (!playing || !lyricsEnabled || lyricLines.isEmpty()) return;
            pushLyriconState(false);
            if (islandCompat) {
                String line = lyricAt(currentPosition());
                if (!line.equals(islandLine)) {
                    islandLine = line;
                    if (islandNotifier != null) {
                        islandNotifier.update(line, title, artist, artwork, playing, currentPosition(), duration);
                        recordDiagnostic("island", "line→" + line);
                    }
                    refreshNotification();
                }
            }
            mainHandler.postDelayed(this, LYRICON_TICK_MS);
        }
    };

    private void emit(String action) {
        ActionListener listener = actionListener;
        if (listener != null) listener.onAction(action);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        islandNotifier = new IslandLyricNotifier(this);
        if (VivoIslandNotifier.isSupported()) vivoIslandNotifier = new VivoIslandNotifier(this);
        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CeruMusic:Playback");
            wakeLock.setReferenceCounted(false);
        }
        mediaSession = new MediaSession(this, "CeruMusic");
        mediaSession.setFlags(
                MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                        | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setSessionActivity(contentIntent());
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                emit("play");
            }

            @Override
            public void onPause() {
                emit("pause");
            }

            @Override
            public void onSkipToNext() {
                emit("next");
            }

            @Override
            public void onSkipToPrevious() {
                emit("previous");
            }

            @Override
            public void onSeekTo(long pos) {
                emit("seek:" + pos);
            }

            @Override
            public void onPlayFromMediaId(String id, Bundle extras) {
                if (id == null || id.isEmpty() || VIVO_EMPTY_MEDIA_ID.equals(id)) return;
                recordDiagnostic("vivo", "playFromMediaId " + id);
                emit("playFromMediaId:" + id);
            }

            @Override
            public void onSkipToQueueItem(long id) {
                if (id < 0) return;
                recordDiagnostic("vivo", "skipToQueueItem " + id);
                emit("skipToQueueItem:" + id);
            }

            @Override
            public void onSetRating(Rating rating) {
                if (rating == null || rating.getRatingStyle() != Rating.RATING_HEART) return;
                boolean favorite = rating.hasHeart();
                synchronized (vivoLock) { vivoFavorite = favorite; }
                recordDiagnostic("vivo", "setRating heart=" + favorite);
                emit(favorite ? "favorite:true" : "favorite:false");
                updateMetadata();
                publishVivoExtras(false);
                refreshNotification();
                refreshVivoIsland();
            }

            @Override
            public void onCustomAction(String action, Bundle extras) {
                if (VIVO_ACTION_PLAY_MODE.equals(action)) {
                    int mode = readVivoLoopMode(extras);
                    if (mode >= 1 && mode <= 3) {
                        synchronized (vivoLock) { vivoLoopMode = mode; }
                        recordDiagnostic("vivo", "playMode " + mode);
                        emit("setLoopMode:" + mode);
                    }
                    return;
                }
                super.onCustomAction(action, extras);
            }

            @Override
            public void onStop() {
                emit("stop");
            }
        });
        setSessionToken(mediaSession.getSessionToken());
        mediaSession.setActive(true);
        registerReceiver(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    }

    /** vivo MusicWidgetMix / 系统媒体浏览器从这里取会话 token 和列表。 */
    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        return new BrowserRoot(VIVO_ROOT_ID, null);
    }

    @Override
    public void onLoadChildren(String parentId, Result<List<MediaBrowser.MediaItem>> result) {
        onLoadChildren(parentId, result, null);
    }

    @Override
    public void onLoadChildren(
            String parentId,
            Result<List<MediaBrowser.MediaItem>> result,
            Bundle options
    ) {
        result.sendResult(buildVivoChildren(parentId, options));
    }

    private List<MediaBrowser.MediaItem> buildVivoChildren(String parentId, Bundle options) {
        if (VIVO_ROOT_ID.equals(parentId) || parentId == null || parentId.isEmpty()) {
            List<MediaBrowser.MediaItem> root = new ArrayList<>();
            root.add(vivoFolderItem(VIVO_CURRENT_LIST, "正在播放", "当前播放队列"));
            root.add(vivoFolderItem(VIVO_FAVORITE_LIST, "收藏", "我喜欢的歌曲"));
            root.add(vivoFolderItem(VIVO_LOCAL_LIST, "本地音乐", "本地歌曲"));
            return root;
        }
        List<VivoLibraryItem> source = null;
        if (VIVO_CURRENT_LIST.equals(parentId)) {
            synchronized (vivoLock) { source = new ArrayList<>(vivoQueue); }
        } else if (VIVO_FAVORITE_LIST.equals(parentId)) {
            synchronized (vivoLock) { source = new ArrayList<>(vivoFavorites); }
        } else if (VIVO_LOCAL_LIST.equals(parentId)) {
            source = new ArrayList<>();
        }
        if (source == null) return vivoEmptyList();
        int page = 0;
        if (options != null) {
            Object raw = options.get(VIVO_KEY_PAGE);
            if (raw instanceof Number) {
                page = Math.max(0, ((Number) raw).intValue());
            } else if (raw != null) {
                try {
                    page = Math.max(0, Integer.parseInt(String.valueOf(raw)));
                } catch (NumberFormatException ignored) {
                }
            }
        }
        long from = (long) page * VIVO_PAGE_SIZE;
        if (source.isEmpty() || from >= source.size()) return vivoEmptyList();
        int start = (int) from;
        int end = (int) Math.min(source.size(), from + VIVO_PAGE_SIZE);
        boolean hasMore = end < source.size();
        List<MediaBrowser.MediaItem> items = new ArrayList<>(end - start);
        for (int index = start; index < end; index++) {
            VivoLibraryItem item = source.get(index);
            Bundle extras = new Bundle();
            extras.putBoolean(VIVO_KEY_HAS_MORE, hasMore);
            extras.putInt(VIVO_KEY_PAGE, page + 1);
            extras.putLong(VIVO_SUPPORT_EVENT, VIVO_SUPPORT_EVENTS);
            MediaDescription.Builder description = new MediaDescription.Builder()
                    .setMediaId(parentId + ":" + index)
                    .setTitle(item.title.isEmpty() ? "未知歌曲" : item.title)
                    .setSubtitle(item.artist)
                    .setDescription(item.album)
                    .setExtras(extras);
            String artUri = normalizeVivoArtworkUri(item.artwork);
            if (!artUri.isEmpty()) description.setIconUri(Uri.parse(artUri));
            items.add(new MediaBrowser.MediaItem(description.build(), MediaBrowser.MediaItem.FLAG_PLAYABLE));
        }
        return items;
    }

    private List<MediaBrowser.MediaItem> vivoEmptyList() {
        Bundle extras = new Bundle();
        extras.putBoolean(VIVO_KEY_HAS_MORE, false);
        extras.putInt(VIVO_KEY_PAGE, 0);
        extras.putLong(VIVO_SUPPORT_EVENT, VIVO_SUPPORT_EVENTS);
        MediaDescription description = new MediaDescription.Builder()
                .setMediaId(VIVO_EMPTY_MEDIA_ID)
                .setTitle("暂无歌曲")
                .setSubtitle("播放后自动同步")
                .setExtras(extras)
                .build();
        return Collections.singletonList(new MediaBrowser.MediaItem(description, 0));
    }

    private MediaBrowser.MediaItem vivoFolderItem(String id, String title, String subtitle) {
        Bundle extras = new Bundle();
        extras.putLong(VIVO_SUPPORT_EVENT, VIVO_SUPPORT_EVENTS);
        MediaDescription description = new MediaDescription.Builder()
                .setMediaId(id)
                .setTitle(title)
                .setSubtitle(subtitle)
                .setExtras(extras)
                .build();
        return new MediaBrowser.MediaItem(description, MediaBrowser.MediaItem.FLAG_BROWSABLE);
    }

    private void applyVivoLibrary(String raw) {
        try {
            JSONObject data = new JSONObject(raw);
            List<VivoLibraryItem> queue = parseVivoLibraryItems(data.optJSONArray("queue"));
            List<VivoLibraryItem> favorites = parseVivoLibraryItems(data.optJSONArray("favorites"));
            int loopMode = normalizeVivoLoopMode(data.optInt("mode", 1));
            boolean favorite = data.optBoolean("favorite", false);
            String snapshotCurrentKey = trimVivoText(data.optString("currentKey", ""), 400);
            int snapshotCurrentIndex = data.optInt("currentIndex", -1);
            synchronized (vivoLock) {
                vivoQueue.clear();
                vivoQueue.addAll(queue);
                vivoFavorites.clear();
                vivoFavorites.addAll(favorites);
                vivoLoopMode = loopMode;
                vivoFavorite = favorite;
                vivoSnapshotCurrentKey = snapshotCurrentKey;
                vivoSnapshotCurrentIndex = snapshotCurrentIndex;
            }
            recordDiagnostic("vivo", "library queue=" + queue.size()
                    + " favorites=" + favorites.size() + " mode=" + loopMode
                    + " favorite=" + favorite);
            notifyVivoChildrenChanged();
            if (mediaSession != null) {
                updateSession();
                refreshNotification();
            }
        } catch (Throwable error) {
            recordDiagnostic("vivo", "library parse failed: " + error);
        }
    }

    private static List<VivoLibraryItem> parseVivoLibraryItems(JSONArray array) {
        List<VivoLibraryItem> items = new ArrayList<>();
        if (array == null) return items;
        int limit = Math.min(array.length(), VIVO_MAX_LIBRARY_ITEMS);
        for (int index = 0; index < limit; index++) {
            JSONObject item = array.optJSONObject(index);
            if (item == null) continue;
            String key = trimVivoText(item.optString("key", ""), 400);
            if (key.isEmpty()) continue;
            items.add(new VivoLibraryItem(
                    key,
                    trimVivoText(item.optString("title", ""), 300),
                    trimVivoText(item.optString("artist", ""), 300),
                    trimVivoText(item.optString("album", ""), 300),
                    trimVivoText(item.optString("artwork", ""), 2000),
                    Math.max(0L, item.optLong("durationMs", 0L))
            ));
        }
        return items;
    }

    private static String trimVivoText(String value, int max) {
        if (value == null) return "";
        String trimmed = value.trim();
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    private static int normalizeVivoLoopMode(int mode) {
        return mode >= 1 && mode <= 3 ? mode : 1;
    }

    /** Card covers must be fetchable by the widget: http(s) only, ~480px placeholder. */
    private static String normalizeVivoArtworkUri(String raw) {
        if (raw == null) return "";
        String value = raw.trim();
        if (value.isEmpty()) return "";
        value = value.replace("{size}", "480").replace("{SIZE}", "480");
        if (value.startsWith("//")) value = "https:" + value;
        try {
            Uri uri = Uri.parse(value);
            String scheme = uri.getScheme();
            if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                return uri.toString();
            }
        } catch (Throwable ignored) {
        }
        return "";
    }

    private static int readVivoLoopMode(Bundle extras) {
        if (extras == null) return -1;
        Object raw = extras.get(VIVO_LOOP_MODE_KEY);
        if (raw instanceof Number) return ((Number) raw).intValue();
        if (raw != null) {
            try {
                return Integer.parseInt(String.valueOf(raw));
            } catch (NumberFormatException ignored) {
            }
        }
        return -1;
    }

    private void notifyVivoChildrenChanged() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        String[] parents = new String[]{
                VIVO_ROOT_ID, VIVO_CURRENT_LIST, VIVO_FAVORITE_LIST, VIVO_LOCAL_LIST
        };
        for (String parent : parents) {
            try {
                notifyChildrenChanged(parent);
            } catch (Throwable ignored) {
            }
        }
    }

    private String currentVivoMediaId() {
        String key = songKey == null || songKey.isEmpty() ? mediaId : songKey;
        if (key != null && !key.isEmpty()) {
            synchronized (vivoLock) {
                if (key.equals(vivoSnapshotCurrentKey)
                        && vivoSnapshotCurrentIndex >= 0
                        && vivoSnapshotCurrentIndex < vivoQueue.size()
                        && key.equals(vivoQueue.get(vivoSnapshotCurrentIndex).key)) {
                    return VIVO_CURRENT_LIST + ":" + vivoSnapshotCurrentIndex;
                }
                for (int index = 0; index < vivoQueue.size(); index++) {
                    if (key.equals(vivoQueue.get(index).key)) {
                        return VIVO_CURRENT_LIST + ":" + index;
                    }
                }
            }
        }
        return key == null ? "" : key;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_UPDATE;

        if (ACTION_STOP.equals(action)) {
            stopPlayback();
            return START_NOT_STICKY;
        }

        if (ACTION_LIBRARY.equals(action)) {
            String library = intent != null ? intent.getStringExtra("library") : null;
            if (library != null && !library.isEmpty()) applyVivoLibrary(library);
            return START_NOT_STICKY;
        }

        if (ACTION_PROGRESS.equals(action)) {
            if (!foregroundStarted) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (intent != null) {
                long next = intent.getLongExtra("position", position);
                long nativePos = currentPosition();
                boolean songChanged = takeSongKey(intent);
                // 换歌后第一个进度必然是「小值」，此时旧位置毫无意义，直接采纳。
                if (songChanged) {
                    setPosition(next);
                    recordDiagnostic("progress", "song switched, reset to " + next);
                } else if (!playing || next >= nativePos) {
                    setPosition(next);
                } else if (next > nativePos - LYRICON_SEEK_JUMP_MS) {
                    recordDiagnostic("progress", "clamp stale progress " + next + " -> " + nativePos);
                    setPosition(nativePos);
                } else {
                    String message = "ignore stale progress " + next + " < " + nativePos;
                    Log.d("CeruLyrics", message);
                    recordDiagnostic("progress", message);
                }
                if (intent.hasExtra("duration")) duration = intent.getLongExtra("duration", duration);
                noteProgressPosition(position);
                if (intent.hasExtra("islandCompat")) {
                    boolean nextCompat = intent.getBooleanExtra("islandCompat", islandCompat);
                    if (nextCompat != islandCompat) {
                        islandCompat = nextCompat;
                        islandLine = "";
                        recordDiagnostic("island", "compat " + (islandCompat ? "on" : "off"));
                        refreshIsland();
                    }
                }
            }
            updatePlaybackState();
            return START_STICKY;
        }

        if (ACTION_SEEK.equals(action)) {
            if (!foregroundStarted) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (intent != null) {
                if (intent.hasExtra("position")) setPosition(intent.getLongExtra("position", position));
                if (intent.hasExtra("duration")) duration = intent.getLongExtra("duration", duration);
                takeSongKey(intent);
            }
            lastProgressReportPosition = position;
            lastProgressReportAt = SystemClock.elapsedRealtime();
            recordDiagnostic("seek", "position=" + position + " duration=" + duration);
            updatePlaybackState();
            updateTicker();
            return START_STICKY;
        }

        if (ACTION_LYRICS.equals(action)) {
            String payload = intent != null ? intent.getStringExtra("lyrics") : null;
            if (!foregroundStarted) {
                pendingLyrics = payload;
                stopSelf();
                return START_NOT_STICKY;
            }
            applyLyrics(payload);
            return START_STICKY;
        }

        if (intent != null) {
            if (intent.hasExtra("title")) title = intent.getStringExtra("title");
            if (intent.hasExtra("artist")) artist = intent.getStringExtra("artist");
            if (intent.hasExtra("duration")) duration = intent.getLongExtra("duration", duration);
            if (intent.hasExtra("artwork")) updateArtwork(intent.getStringExtra("artwork"));
            pauseOnNoisy = intent.getBooleanExtra("pauseOnNoisy", pauseOnNoisy);
            mixWithOthers = intent.getBooleanExtra("mixWithOthers", mixWithOthers);
            boolean nextIslandCompat = intent.getBooleanExtra("islandCompat", islandCompat);
            if (nextIslandCompat != islandCompat) {
                islandCompat = nextIslandCompat;
                islandLine = "";
                recordDiagnostic("island", "compat " + (islandCompat ? "on" : "off"));
                refreshIsland();
            }
            playing = intent.getBooleanExtra("playing", playing);
            long next = intent.getLongExtra("position", currentPosition());
            long nativePos = currentPosition();
            boolean songChanged = takeSongKey(intent);
            // Start/pause and explicit seeks may set any position. A plain
            // update that falls behind the native estimate means the WebView
            // timer was throttled; clamping forward keeps the shared lyric
            // timeline moving instead of replaying the first lines.
            if (ACTION_START.equals(action) || songChanged || !playing || next >= nativePos) {
                setPosition(next);
            } else if (next > nativePos - LYRICON_SEEK_JUMP_MS) {
                recordDiagnostic("progress", "clamp stale update " + next + " -> " + nativePos);
                setPosition(nativePos);
            } else {
                String message = "ignore stale update " + next + " < " + nativePos;
                Log.d("CeruLyrics", message);
                recordDiagnostic("progress", message);
            }
            noteProgressPosition(position);
            if (ACTION_START.equals(action) || songChanged || ACTION_TOGGLE.equals(action)) {
                lastProgressReportPosition = position;
                lastProgressReportAt = SystemClock.elapsedRealtime();
            }
        }

        if (ACTION_TOGGLE.equals(action)) {
            emit(playing ? "pause" : "play");
        } else if (ACTION_PREVIOUS.equals(action)) {
            emit("previous");
        } else if (ACTION_NEXT.equals(action)) {
            emit("next");
        }

        if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action) || ACTION_TOGGLE.equals(action)
                || ACTION_PREVIOUS.equals(action) || ACTION_NEXT.equals(action)) {
            if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action)) updateAudioFocus();
            startAsForeground();
            if (pendingLyrics != null) {
                String payload = pendingLyrics;
                pendingLyrics = null;
                applyLyrics(payload);
            }
            updateSession();
            updateWakeLock();
            updateTicker();
        }
        return START_STICKY;
    }

    private void setPosition(long value) {
        position = Math.max(0, value);
        if (duration > 0) position = Math.min(position, duration);
        positionBaseRealtime = SystemClock.elapsedRealtime();
    }

    /**
     * Tracks whether the WebView media clock is actually moving. Repeated
     * progress intents with the same position mean the stream stalled even if
     * the JS timer still fires occasionally.
     */
    private void noteProgressPosition(long next) {
        long now = SystemClock.elapsedRealtime();
        if (!playing) {
            lastProgressReportAt = now;
            lastProgressReportPosition = next;
            return;
        }
        if (lastProgressReportPosition < 0 || Math.abs(next - lastProgressReportPosition) >= 200) {
            lastProgressReportPosition = next;
            lastProgressReportAt = now;
        }
    }

    /**
     * 更新当前曲目标识，返回 true 表示换歌了。
     * 换歌后上一首的 position 已经没有任何意义，必须允许它「倒退」。
     */
    private boolean takeSongKey(Intent intent) {
        String next = intent != null ? intent.getStringExtra("id") : null;
        if (next == null || next.isEmpty() || next.equals(songKey)) return false;
        songKey = next;
        return true;
    }

    private long currentPosition() {
        if (!playing) return position;
        long elapsed = Math.max(0, SystemClock.elapsedRealtime() - positionBaseRealtime);
        long value = position + elapsed;
        if (duration > 0) value = Math.min(value, duration);
        return value;
    }

    /** 当前位置对应的歌词行；还没唱到第一句时返回空串。 */
    private String lyricAt(long pos) {
        String text = "";
        for (int i = 0; i < lyricLines.size(); i++) {
            LyricLineData line = lyricLines.get(i);
            if (line.start > pos) break;
            text = line.text;
        }
        return text == null ? "" : text;
    }

    /**
     * 岛歌词开关、歌词负载或曲目变化后，把当前行刷新到实时通知上。
     * 关掉开关或没有歌词时撤掉这张卡片。
     */
    private void refreshIsland() {
        if (islandNotifier == null) return;
        if (!islandCompat) {
            islandNotifier.hide();
            return;
        }
        String line = lyricAt(currentPosition());
        islandLine = line;
        islandNotifier.update(line, title, artist, artwork, playing, currentPosition(), duration);
    }

    /** vivo SuperX top-island best effort; ignored on devices without the scene grant. */
    private void refreshVivoIsland() {
        if (vivoIslandNotifier == null) return;
        if (!playing && lyricLines.isEmpty()) {
            vivoIslandNotifier.hide();
            return;
        }
        vivoIslandNotifier.update(
                lyricAt(currentPosition()), title, artist, artwork,
                playing, currentPosition(), duration
        );
    }

    private void updateTicker() {
        mainHandler.removeCallbacks(progressTicker);
        mainHandler.removeCallbacks(lyricTicker);
        if (playing) {
            mainHandler.post(progressTicker);
            if (lyricsEnabled && !lyricLines.isEmpty()) mainHandler.post(lyricTicker);
        }
    }

    private PendingIntent contentIntent() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
                this,
                1,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void startAsForeground() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        foregroundStarted = true;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "音乐播放",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    private PendingIntent serviceIntent(String action, int requestCode) {
        Intent intent = new Intent(this, MediaPlaybackService.class).setAction(action);
        return PendingIntent.getService(
                this,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private Notification buildNotification() {
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        builder.setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(title)
                .setContentText(artist)
                .setContentIntent(contentIntent())
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setOngoing(playing)
                .setShowWhen(false)
                .addAction(
                        new Notification.Action.Builder(
                                Icon.createWithResource(this, R.drawable.ic_media_previous),
                                "上一首",
                                serviceIntent(ACTION_PREVIOUS, 11)
                        ).build()
                )
                .addAction(
                        new Notification.Action.Builder(
                                Icon.createWithResource(
                                        this,
                                        playing ? R.drawable.ic_media_pause : R.drawable.ic_media_play
                                ),
                                playing ? "暂停" : "播放",
                                serviceIntent(ACTION_TOGGLE, 12)
                        ).build()
                )
                .addAction(
                        new Notification.Action.Builder(
                                Icon.createWithResource(this, R.drawable.ic_media_next),
                                "下一首",
                                serviceIntent(ACTION_NEXT, 13)
                        ).build()
                )
                .setStyle(
                        new Notification.MediaStyle()
                                .setMediaSession(mediaSession.getSessionToken())
                                .setShowActionsInCompactView(0, 1, 2)
                );

        if (artwork != null) builder.setLargeIcon(artwork);

        // 媒体卡片本身也带上当前歌词：系统岛通常优先展示这条媒体卡片，
        // API 36 起 shortCriticalText 就是卡片/岛上的主文案。
        if (islandCompat && lyricsEnabled && playing && Build.VERSION.SDK_INT >= 36) {
            try {
                String line = lyricAt(currentPosition());
                if (!line.isEmpty()) builder.setShortCriticalText(line);
            } catch (Throwable ignored) {
            }
        }

        if (duration > 0) {
            int progress = (int) Math.min(
                    1000L,
                    Math.round(currentPosition() * 1000.0 / (double) duration)
            );
            builder.setProgress(1000, Math.max(0, progress), false);
        } else {
            builder.setProgress(0, 0, false);
        }
        return builder.build();
    }

    private void refreshNotification() {
        if (!foregroundStarted) return;
        NotificationManager manager =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification());
    }

    /** Accepts the current lyric timeline from the WebView and republishes it. */
    private void applyLyrics(String raw) {
        lyricLines.clear();
        colorOsLyric = null;
        if (raw == null || raw.isEmpty()) {
            clearLyriconSong();
            updateMetadata();
            updatePlaybackState();
            refreshNotification();
            return;
        }
        try {
            JSONObject data = new JSONObject(raw);
            lyricsEnabled = data.optBoolean("enabled", true);
            lyricsTranslation = data.optBoolean("translation", true);
            String nextId = data.optString("id", "");
            // 歌词负载里的 id 必须和播放卡（MediaSession）用的是同一个标识。
            // 以前这里直接覆盖 mediaId，换歌后两边一改一改地抖动，
            // 系统 UI 就把歌词绑到了上一张卡片上，表现为「不上岛」。
            if (!nextId.isEmpty() && !nextId.equals(mediaId)) {
                recordDiagnostic("lyrics", "id drift " + mediaId + " -> " + nextId);
                lyricGeneration += 1;
                mediaId = nextId;
            }
            title = data.optString("title", title);
            artist = data.optString("artist", artist);
            album = data.optString("album", "");
            long nextDuration = data.optLong("duration", duration);
            if (nextDuration > 0) duration = nextDuration;
            JSONArray lines = data.optJSONArray("lines");
            if (lines != null) {
                List<LyricLineData> parsed = new ArrayList<>(lines.length());
                for (int index = 0; index < lines.length(); index++) {
                    JSONObject line = lines.optJSONObject(index);
                    if (line == null) continue;
                    String text = line.optString("text", "").trim();
                    if (text.isEmpty()) continue;
                    long start = Math.max(0, line.optLong("start", 0));
                    long end = line.optLong("end", 0);
                    String translation = lyricsTranslation ? line.optString("translation", "") : "";
                    parsed.add(new LyricLineData(
                            start,
                            end,
                            text,
                            translation,
                            parseWords(line.optJSONArray("words"), start)
                    ));
                }
                Collections.sort(parsed, (left, right) -> Long.compare(left.start, right.start));
                for (int index = 0; index < parsed.size(); index++) {
                    LyricLineData line = parsed.get(index);
                    long end = line.end;
                    // Missing/overlapping end times make several lines active at
                    // once; Lyricon then keeps showing one of them. Fall back to
                    // the next line's start, then to a 5 second window.
                    if (end <= line.start && index + 1 < parsed.size()) {
                        end = parsed.get(index + 1).start;
                    }
                    if (end <= line.start) end = line.start + 5000;
                    lyricLines.add(new LyricLineData(line.start, end, line.text, line.translation, line.words));
                }
                Log.d("CeruLyrics", "timeline " + lyricLines.size() + " lines, "
                        + (lyricLines.isEmpty() ? 0 : lyricLines.get(0).start) + ".."
                        + (lyricLines.isEmpty() ? 0 : lyricLines.get(lyricLines.size() - 1).end));
                recordDiagnostic("lyrics", "song=" + mediaId
                        + " lines=" + lyricLines.size()
                        + " words=" + countWords()
                        + " first=" + (lyricLines.isEmpty() ? 0 : lyricLines.get(0).start)
                        + " last=" + (lyricLines.isEmpty() ? 0 : lyricLines.get(lyricLines.size() - 1).end)
                        + " enabled=" + lyricsEnabled);
            }
        } catch (Exception error) {
            recordDiagnostic("lyrics", "parse failed: " + error);
        }

        if (lyricsEnabled && !lyricLines.isEmpty()) {
            publishLyriconSong();
            colorOsLyric = buildColorOsLyric();
        } else {
            recordDiagnostic("lyrics", "cleared: enabled=" + lyricsEnabled
                    + " lines=" + lyricLines.size());
            clearLyriconSong();
        }
        updateMetadata();
        publishVivoExtras(false);
        refreshVivoIsland();
        updatePlaybackState();
        refreshNotification();
        refreshIsland();
    }

    private void ensureLyricon() {
        if (lyriconProvider != null) return;
        try {
            ProviderInfo info = new ProviderInfo(
                    getPackageName(),
                    getPackageName(),
                    null,
                    null,
                    null
            );
            LyriconProvider provider = LyriconFactory.INSTANCE.createProvider(
                    this,
                    info,
                    null,
                    "com.android.systemui"
            );
            provider.setAutoSync(true);
            provider.register();
            lyriconProvider = provider;
            recordDiagnostic("lyricon", "provider ready");
        } catch (Throwable error) {
            lyriconProvider = null;
            recordDiagnostic("lyricon", "provider unavailable: " + error);
        }
    }

    /**
     * 逐字时间：WebView 已经归一化过（绝对毫秒、按行裁剪），这里只做兜底，
     * 少于两个字就当作没有逐字数据，交给整行进度。
     */
    private static List<LyricWord> parseWords(JSONArray array, long lineStart) {
        if (array == null || array.length() == 0) return null;
        List<LyricWord> words = new ArrayList<>(array.length());
        for (int index = 0; index < array.length(); index++) {
            JSONObject item = array.optJSONObject(index);
            if (item == null) continue;
            String text = item.optString("text", "");
            if (text.isEmpty()) continue;
            long begin = Math.max(lineStart, item.optLong("start", lineStart));
            long end = item.optLong("end", 0);
            words.add(new LyricWord(
                    begin,
                    end > begin ? end : begin,
                    end > begin ? end - begin : 0,
                    text,
                    null
            ));
        }
        if (words.size() < 2) return null;
        Collections.sort(words, (left, right) -> Long.compare(left.getBegin(), right.getBegin()));
        for (int index = 0; index < words.size(); index++) {
            LyricWord word = words.get(index);
            if (word.getEnd() > word.getBegin()) continue;
            LyricWord next = index + 1 < words.size() ? words.get(index + 1) : null;
            long end = next != null && next.getBegin() > word.getBegin()
                    ? next.getBegin()
                    : word.getBegin() + 500;
            word.setEnd(end);
            word.setDuration(Math.max(0, end - word.getBegin()));
        }
        return words;
    }

    private int countWords() {
        int total = 0;
        for (LyricLineData line : lyricLines) total += line.words.size();
        return total;
    }

    private void publishLyriconSong() {
        if (!lyricsEnabled || lyricLines.isEmpty()) {
            clearLyriconSong();
            return;
        }
        ensureLyricon();
        if (lyriconProvider == null) {
            recordDiagnostic("lyricon", "skip publish: no provider");
            return;
        }
        try {
            List<RichLyricLine> lines = new ArrayList<>(lyricLines.size());
            for (LyricLineData line : lyricLines) {
                lines.add(new RichLyricLine(
                        line.start,
                        line.end,
                        Math.max(1, line.end - line.start),
                        false,
                        null,
                        line.text,
                        line.words.isEmpty() ? null : line.words,
                        null,
                        null,
                        line.translation.isEmpty() ? null : line.translation,
                        null,
                        null
                ));
            }
            Song song = new Song(
                    mediaId.isEmpty() ? title + "-" + artist : mediaId,
                    title,
                    artist,
                    duration,
                    null,
                    ExtensionsKt.normalize(lines)
            );
            RemotePlayer player = lyriconProvider.getPlayer();
            player.setDisplayTranslation(lyricsTranslation);
            player.setDisplayRoma(false);
            player.setSong(song);
            recordDiagnostic("lyricon", "setSong lines=" + lines.size()
                    + " words=" + countWords()
                    + " id=" + song.getId() + " mediaId=" + mediaId
                    + " duration=" + song.getDuration());
            try {
                player.setPositionUpdateInterval((int) LYRICON_TICK_MS);
            } catch (Throwable ignored) {
            }
            // setSong 会重置中心服务的显示进度，必须紧接着把状态和位置补回去。
            lyriconPlaying = null;
            lyriconPosition = -1;
            pushLyriconState(true);
            mainHandler.removeCallbacks(lyricTicker);
            if (playing) mainHandler.post(lyricTicker);
        } catch (Throwable error) {
            recordDiagnostic("lyricon", "publish failed: " + error);
        }
    }

    private void clearLyriconSong() {
        lyriconPlaying = null;
        lyriconPosition = -1;
        lastLyriconDiagnosticAt = 0;
        recordDiagnostic("lyricon", "clear song");
        mainHandler.removeCallbacks(lyricTicker);
        if (lyriconProvider == null) return;
        try {
            lyriconProvider.getPlayer().setPlaybackState(false);
        } catch (Throwable ignored) {
        }
        try {
            lyriconProvider.getPlayer().setSong(null);
        } catch (Throwable ignored) {
        }
    }

    private void updateLyriconPlayback() {
        pushLyriconState(false);
    }

    /**
     * 同步歌词进度。顺序很关键：状态 → 带速度的 PlaybackState → 位置。
     * 反过来写的话，中心服务处理播放状态时会重置进度，刚写进去的位置就丢了，
     * 表现就是歌词一直卡在开头。
     */
    private void pushLyriconState(boolean force) {
        if (lyriconProvider == null || lyricLines.isEmpty()) return;
        try {
            RemotePlayer player = lyriconProvider.getPlayer();
            long position = currentPosition();
            long now = SystemClock.elapsedRealtime();
            if (force || now - lastLyriconDiagnosticAt >= 5000) {
                lastLyriconDiagnosticAt = now;
                recordDiagnostic("position", "pos=" + position + " playing=" + playing
                        + " lines=" + lyricLines.size());
            }
            boolean stateChanged = force || lyriconPlaying == null || lyriconPlaying != playing;
            if (stateChanged) {
                lyriconPlaying = playing;
                try {
                    // 手动位置模式：中心服务按 setPositionUpdateInterval 读取
                    // 下面写入的共享内存位置，不再根据 PlaybackState 自行外推。
                    player.setPlaybackState(playing);
                } catch (Throwable ignored) {
                }
            }
            // 位置必须是最后一个动作；跳变时先明确告诉中心服务这是一次 seek。
            if (lyriconPosition >= 0
                    && Math.abs(position - lyriconPosition) >= LYRICON_SEEK_JUMP_MS) {
                try {
                    player.seekTo(position);
                } catch (Throwable ignored) {
                }
            }
            player.setPosition(position);
            lyriconPosition = position;
        } catch (Throwable ignored) {
        }
    }

    private void destroyLyricon() {
        lyriconPlaying = null;
        lyriconPosition = -1;
        mainHandler.removeCallbacks(lyricTicker);
        if (lyriconProvider == null) return;
        try {
            lyriconProvider.getPlayer().setSong(null);
        } catch (Throwable ignored) {
        }
        try {
            lyriconProvider.destroy();
        } catch (Throwable ignored) {
        }
        lyriconProvider = null;
    }

    /** ColorOS / OPlus lock screen lyrics read this JSON from the media metadata. */
    private String buildColorOsLyric() {
        try {
            StringBuilder lrc = new StringBuilder();
            StringBuilder translation = new StringBuilder();
            for (LyricLineData line : lyricLines) {
                lrc.append('[').append(timestamp(line.start)).append(']')
                        .append(singleLine(line.text)).append('\n');
                if (!line.translation.isEmpty()) {
                    translation.append('[').append(timestamp(line.start)).append(']')
                            .append(singleLine(line.translation)).append('\n');
                }
            }
            JSONObject payload = new JSONObject()
                    .put("songName", title)
                    .put("artist", artist)
                    .put("songId", mediaId)
                    .put("lyricType", 0)
                    .put("lyric", lrc.toString())
                    .put("noLyric", lyricLines.isEmpty())
                    .put("provider", getPackageName())
                    .put("sessionGeneration", lyricGeneration);
            if (translation.length() > 0) {
                payload.put("translationLyric", translation.toString());
            }
            String value = payload.toString();
            return value.length() <= 128 * 1024 ? value : null;
        } catch (Exception error) {
            return null;
        }
    }

    /** vivo 原子随身听 / 锁屏卡片按 LRC 文本读歌词，时间戳是两位百分秒。 */
    private String buildVivoLrc() {
        StringBuilder lrc = new StringBuilder();
        for (LyricLineData line : lyricLines) {
            lrc.append('[').append(vivoTimestamp(line.start)).append(']')
                    .append(singleLine(line.text)).append('\n');
        }
        return lrc.toString();
    }

    private static String vivoTimestamp(long timeMs) {
        long centis = Math.max(0, timeMs) / 10L;
        long minutes = centis / 6000L;
        long seconds = (centis / 100L) % 60L;
        long hundredths = centis % 100L;
        return String.format(Locale.ROOT, "%02d:%02d.%02d", minutes, seconds, hundredths);
    }

    /**
     * vivo 的协作控制器读 MediaSession extras，且只在 Bundle 内容变化时回调。
     * 只在换歌、歌词就绪/变化、循环模式变化时发送一次；force=true 由 25 秒
     * ticker 用于兜底重发。帧号递增避免相同内容的 Bundle 被系统去重。
     */
    private void publishVivoExtras(boolean force) {
        if (mediaSession == null) return;
        String targetMediaId = currentVivoMediaId();
        if (targetMediaId.isEmpty()) return;
        String lrc = lyricsEnabled && !lyricLines.isEmpty() ? buildVivoLrc() : "";
        int loopMode;
        synchronized (vivoLock) { loopMode = vivoLoopMode; }
        long now = SystemClock.elapsedRealtime();
        boolean unchanged = vivoExtrasValid
                && targetMediaId.equals(vivoLastExtrasMediaId)
                && lrc.equals(vivoLastExtrasLyric)
                && loopMode == vivoLastExtrasLoopMode;
        if (!force && unchanged) return;
        // Periodic fallback should not keep clearing lyrics on tracks without lyrics.
        if (force && lrc.isEmpty()) return;
        try {
            Bundle extras = new Bundle();
            extras.putString(VIVO_EXTRA_ACTION, VIVO_ACTION_LRC);
            extras.putString(VIVO_EXTRA_LYRIC, lrc);
            extras.putString(VIVO_EXTRA_MEDIA_ID, targetMediaId);
            extras.putInt(VIVO_FRAME, ++vivoFrame);
            extras.putLong(VIVO_SUPPORT_EVENT, VIVO_SUPPORT_EVENTS);
            extras.putLong(VIVO_LOOP_MODE_KEY, loopMode);
            mediaSession.setExtras(extras);
            vivoExtrasValid = true;
            vivoLastExtrasMediaId = targetMediaId;
            vivoLastExtrasLyric = lrc;
            vivoLastExtrasLoopMode = loopMode;
            lastVivoPublishAt = now;
        } catch (Throwable error) {
            recordDiagnostic("vivo", "publish failed: " + error);
        }
    }

    private static String timestamp(long timeMs) {
        long minutes = timeMs / 60_000L;
        long seconds = (timeMs / 1_000L) % 60L;
        long millis = timeMs % 1_000L;
        return String.format(Locale.ROOT, "%02d:%02d.%03d", minutes, seconds, millis);
    }

    private static String singleLine(String text) {
        return text == null ? "" : text.replace('\r', ' ').replace('\n', ' ');
    }

    private void updateSession() {
        updateMetadata();
        updatePlaybackState();
        publishVivoExtras(false);
        refreshVivoIsland();
    }

    private void updateMetadata() {
        if (mediaSession == null) return;
        String displayTitle = title;
        String displayAlbum = album;
        String vivoMediaId = currentVivoMediaId();
        String normalizedArtUri = normalizeVivoArtworkUri(artworkUrl);
        boolean favorite;
        int loopMode;
        synchronized (vivoLock) {
            favorite = vivoFavorite;
            loopMode = vivoLoopMode;
        }
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, displayTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, displayAlbum)
                .putString(MediaMetadata.METADATA_KEY_MEDIA_ID,
                        vivoMediaId.isEmpty() ? mediaId : vivoMediaId)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
        if (lyricsEnabled && colorOsLyric != null) {
            metadata.putString("lyricInfo", colorOsLyric);
        }
        metadata.putLong(VIVO_SUPPORT_EVENT, VIVO_SUPPORT_EVENTS);
        metadata.putLong(VIVO_LOOP_MODE_KEY, loopMode);
        metadata.putRating(MediaMetadata.METADATA_KEY_RATING, Rating.newHeartRating(favorite));
        if (!normalizedArtUri.isEmpty()) {
            metadata.putString(MediaMetadata.METADATA_KEY_ART_URI, normalizedArtUri);
            metadata.putString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI, normalizedArtUri);
            metadata.putString(MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI, normalizedArtUri);
        }
        if (artwork != null) {
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ART, artwork);
            // Some OEM lock screens use the display icon instead of the album art.
            metadata.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, artwork);
        }
        mediaSession.setMetadata(metadata.build());
    }

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO
                | PlaybackState.ACTION_SET_RATING
                | PlaybackState.ACTION_SKIP_TO_QUEUE_ITEM
                | PlaybackState.ACTION_STOP;
        mediaSession.setPlaybackState(
                new PlaybackState.Builder()
                        .setActions(actions)
                        .setState(
                                playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                                currentPosition(),
                                playing ? 1.0f : 0.0f
                        )
                        .build()
        );
        updateLyriconPlayback();
    }

    /** Loads artwork in the background and refreshes metadata + notification when ready. */
    private void updateArtwork(String url) {
        String next = url == null ? "" : url.trim();
        if (next.equals(artworkUrl)) return;
        artworkUrl = next;
        if (next.isEmpty()) {
            artwork = null;
            refreshNotification();
            return;
        }
        Bitmap cached = ARTWORK_CACHE.get(next);
        if (cached != null) {
            artwork = cached;
            updateSession();
            refreshNotification();
            return;
        }
        artwork = null;
        refreshNotification();
        if (next.equals(loadingArtworkUrl)) return;
        loadingArtworkUrl = next;
        artworkExecutor.execute(() -> {
            Bitmap bitmap = null;
            try {
                bitmap = downloadArtwork(next);
            } catch (Exception ignored) {
            }
            if (bitmap == null) {
                if (next.equals(loadingArtworkUrl)) loadingArtworkUrl = "";
                return;
            }
            ARTWORK_CACHE.put(next, bitmap);
            final Bitmap loaded = bitmap;
            mainHandler.post(() -> {
                if (next.equals(loadingArtworkUrl)) loadingArtworkUrl = "";
                if (!next.equals(artworkUrl)) return;
                artwork = loaded;
                updateSession();
                refreshNotification();
            });
        });
    }

    private Bitmap downloadArtwork(String rawUrl) throws Exception {
        String currentUrl = rawUrl;
        for (int redirects = 0; redirects <= 5; redirects++) {
            URL url = new URL(currentUrl);
            NetworkSafety.validate(this, url);
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(15_000);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("User-Agent", ARTWORK_USER_AGENT);
            connection.setRequestProperty("Accept", "image/*,*/*;q=0.8");
            int status = connection.getResponseCode();
            if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null || location.isEmpty() || redirects == 5) return null;
                currentUrl = new URL(url, location).toString();
                continue;
            }
            if (status < 200 || status >= 300) {
                connection.disconnect();
                return null;
            }
            byte[] data;
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                int total = 0;
                while ((read = input.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_ARTWORK_BYTES) return null;
                    output.write(buffer, 0, read);
                }
                data = output.toByteArray();
            } finally {
                connection.disconnect();
            }
            return decodeArtwork(data);
        }
        return null;
    }

    private static Bitmap decodeArtwork(byte[] data) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (bounds.outWidth / sample > MAX_ARTWORK_SIZE
                || bounds.outHeight / sample > MAX_ARTWORK_SIZE) {
            sample *= 2;
        }
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = sample;
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        return BitmapFactory.decodeByteArray(data, 0, data.length, options);
    }

    private void updateWakeLock() {
        if (wakeLock == null) return;
        if (playing) {
            if (!wakeLock.isHeld()) wakeLock.acquire();
        } else if (wakeLock.isHeld()) {
            wakeLock.release();
        }
    }

    /** Request exclusive focus only when the user turns the mix switch off.
     * A denied request never pauses playback; playback continues without focus. */
    private void updateAudioFocus() {
        if (playing && !mixWithOthers) {
            if (focusHeld || audioManager == null) return;
            focusRequestedAt = SystemClock.elapsedRealtime();
            int result;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attributes = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(attributes)
                            .setOnAudioFocusChangeListener(audioFocusListener)
                            .build();
                }
                result = audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                result = audioManager.requestAudioFocus(audioFocusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
            }
            focusHeld = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            recordDiagnostic("audioFocus", "exclusive request " + result + (focusHeld ? "" : ", continue without focus"));
        } else {
            abandonAudioFocus();
        }
    }

    private void abandonAudioFocus() {
        if (audioManager != null && focusHeld) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                audioManager.abandonAudioFocus(audioFocusListener);
            }
        }
        focusHeld = false;
    }

    private void stopPlayback() {
        playing = false;
        if (vivoIslandNotifier != null) vivoIslandNotifier.hide();
        lastProgressReportAt = 0;
        lastProgressReportPosition = -1;
        lastStallNoticeAt = 0;
        abandonAudioFocus();
        mainHandler.removeCallbacks(progressTicker);
        destroyLyricon();
        updateWakeLock();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        foregroundStarted = false;
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (!playing) {
            stopPlayback();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        abandonAudioFocus();
        mainHandler.removeCallbacks(progressTicker);
        if (islandNotifier != null) islandNotifier.hide();
        destroyLyricon();
        artworkExecutor.shutdownNow();
        try {
            unregisterReceiver(noisyReceiver);
        } catch (IllegalArgumentException ignored) {
        }
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        if (intent == null) return null;
        IBinder binder = super.onBind(intent);
        if (binder != null) return binder;
        // vivo MusicWidgetMix binds with its own action; MediaBrowserService's
        // framework implementation only recognizes the standard browse action.
        // Retry the same framework bind path with that action so the widget
        // receives the browser binder and session token.
        if (VIVO_SERVICE_ACTION.equals(intent.getAction())) {
            return super.onBind(new Intent(intent).setAction(BROWSER_SERVICE_ACTION));
        }
        return null;
    }
}

