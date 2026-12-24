import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Track } from '../playback/player'
import { settingsState } from '../settings'
import { logEvent } from '../logs'
import { toNativeLyricLines, type TimedLyricWord } from '../lyrics/timeline'

interface BackgroundAudioOptions {
  /** 曲目标识：原生侧靠它判断「换歌了」，换歌时允许进度倒退。 */
  id: string
  title: string
  artist: string
  artwork: string
  playing: boolean
  pauseOnNoisy: boolean
  mixWithOthers: boolean
  /** 把当前歌词行写进媒体标题，给不读 Lyricon 的系统岛用。 */
  islandCompat: boolean
  position: number
  duration: number
}

interface BackgroundAudioPlugin {
  start(options: BackgroundAudioOptions): Promise<void>
  update(options: BackgroundAudioOptions): Promise<void>
  progress(options: {
    id: string
    position: number
    duration: number
    islandCompat?: boolean
  }): Promise<void>
  seek(options: { id: string; position: number; duration: number }): Promise<void>
  diagnostics(): Promise<{ entries: string[] }>
  lyrics(options: { payload: string }): Promise<void>
  syncLibrary(options: { payload: string }): Promise<void>
  stop(): Promise<void>
  addListener(
    eventName: 'mediaAction',
    listener: (data: { action: string }) => void
  ): Promise<{ remove: () => Promise<void> }>
}

const BackgroundAudio = registerPlugin<BackgroundAudioPlugin>('BackgroundAudio')
const isNativePlatform = Capacitor.isNativePlatform()

/** 最近一次同步给原生的曲目标识，进度/seek 都带着它，原生据此判断换歌。 */
let activeSongKey = ''

function trackKey(track: Track | undefined): string {
  if (!track) return ''
  return `${track.pluginId ?? ''}:${track.providerId ?? ''}:${track.id ?? ''}`
}

export interface VivoLibraryTrack {
  key: string
  title: string
  artist: string
  album: string
  artwork: string
  durationMs: number
}

export interface VivoLibrarySnapshot {
  queue: VivoLibraryTrack[]
  favorites: VivoLibraryTrack[]
  currentKey: string
  currentIndex: number
  mode: number
  favorite: boolean
}

export type VivoPlayTarget =
  | { kind: 'queue'; index: number }
  | { kind: 'favorite'; track: Track }

const VIVO_CURRENT_LIST_PREFIX = 'vivomusicmix_current_list:'
const VIVO_FAVORITE_LIST_PREFIX = 'vivomusicmix_favorite_list:'
const VIVO_MAX_LIBRARY_ITEMS = 500
const VIVO_MAX_PAYLOAD_CHARS = 300_000

function vivoText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max)
}

function vivoLibraryTrack(track: Track): VivoLibraryTrack {
  return {
    key: vivoText(trackKey(track), 400),
    title: vivoText(track.title, 300),
    artist: vivoText(track.artist, 300),
    album: vivoText(track.album, 300),
    artwork: vivoText(track.artwork, 2000),
    durationMs: Math.max(0, Math.round(Number(track.durationMs) || 0))
  }
}

/** vivo widget loop modes: 1=list, 2=single, 3=random. */
export function vivoLoopModeNumber(mode: string): number {
  if (mode === 'repeat-one') return 2
  if (mode === 'shuffle') return 3
  return 1
}

/** Snapshot pushed to the native MediaBrowserService for the three vivo list trees. */
export function buildVivoLibrarySnapshot(
  player: { queue: Track[]; index: number; mode: string },
  favorites: Track[]
): VivoLibrarySnapshot {
  const current = player.queue[player.index]
  const favorite = Boolean(
    current && favorites.some(item => item.id === current.id && item.providerId === current.providerId)
  )
  return {
    queue: player.queue.slice(0, VIVO_MAX_LIBRARY_ITEMS).map(vivoLibraryTrack),
    favorites: favorites.slice(0, VIVO_MAX_LIBRARY_ITEMS).map(vivoLibraryTrack),
    currentKey: trackKey(current),
    currentIndex: Number.isInteger(player.index) ? player.index : -1,
    mode: vivoLoopModeNumber(player.mode),
    favorite
  }
}

function vivoListIndex(mediaId: string, prefix: string): number | null {
  if (!mediaId.startsWith(prefix)) return null
  const raw = mediaId.slice(prefix.length)
  if (!/^\d+$/.test(raw)) return null
  const index = Number(raw)
  return Number.isSafeInteger(index) ? index : null
}

/** Resolves a vivo list/detail mediaId back to the JS queue or favorite entry. */
export function resolveVivoPlayTarget(
  mediaId: string,
  queue: Track[],
  favorites: Track[]
): VivoPlayTarget | null {
  if (!mediaId || mediaId === 'vivomusicmix:empty') return null
  const currentIndex = vivoListIndex(mediaId, VIVO_CURRENT_LIST_PREFIX)
  if (currentIndex !== null) return currentIndex < queue.length ? { kind: 'queue', index: currentIndex } : null
  const favoriteIndex = vivoListIndex(mediaId, VIVO_FAVORITE_LIST_PREFIX)
  if (favoriteIndex !== null) {
    return favoriteIndex < favorites.length ? { kind: 'favorite', track: favorites[favoriteIndex] } : null
  }
  // Fallback for a widget holding the raw mediaId before the first queue snapshot.
  const rawIndex = queue.findIndex(track => trackKey(track) === mediaId)
  if (rawIndex >= 0) return { kind: 'queue', index: rawIndex }
  return null
}

export function syncBackgroundLibrary(snapshot: VivoLibrarySnapshot): void {
  if (!isNativePlatform) return
  let next = snapshot
  let payload = JSON.stringify(next)
  // Stay well under Android's Binder/Intent extras transaction budget.
  for (let guard = 0; payload.length > VIVO_MAX_PAYLOAD_CHARS && guard < 8; guard++) {
    next = {
      ...next,
      queue: next.queue.slice(0, Math.max(20, Math.floor(next.queue.length / 2))),
      favorites: next.favorites.slice(0, Math.max(20, Math.floor(next.favorites.length / 2)))
    }
    payload = JSON.stringify(next)
  }
  void BackgroundAudio.syncLibrary({ payload }).catch(() => undefined)
}

function optionsFor(
  track: Track,
  playing: boolean,
  positionMs: number,
  durationMs: number
): BackgroundAudioOptions {
  activeSongKey = trackKey(track)
  return {
    id: activeSongKey,
    title: track.title || '澜音',
    artist: track.artist || '',
    // Only remote images can be fetched by the native media service.
    artwork: /^https?:\/\//i.test(track.artwork || '') ? track.artwork : '',
    playing,
    pauseOnNoisy: settingsState.playOnHeadset,
    mixWithOthers: settingsState.allowAudioMix,
    islandCompat: settingsState.islandCompat,
    position: Math.max(0, Math.round(positionMs)),
    duration: Math.max(0, Math.round(durationMs))
  }
}

export function syncBackgroundAudio(
  track: Track,
  playing: boolean,
  positionMs: number,
  durationMs: number
): void {
  if (!isNativePlatform) return
  void BackgroundAudio.update(optionsFor(track, playing, positionMs, durationMs)).catch(
    () => undefined
  )
}

export function startBackgroundAudio(
  track: Track,
  playing: boolean,
  positionMs: number,
  durationMs: number
): void {
  if (!isNativePlatform) return
  void BackgroundAudio.start(optionsFor(track, playing, positionMs, durationMs)).catch(
    () => undefined
  )
}

/** Keeps the lock-screen / notification progress in sync without rebuilding the notification. */
export function syncBackgroundProgress(positionMs: number, durationMs: number): void {
  if (!isNativePlatform) return
  void BackgroundAudio.progress({
    id: activeSongKey,
    position: Math.max(0, Math.round(positionMs)),
    duration: Math.max(0, Math.round(durationMs)),
    islandCompat: settingsState.islandCompat
  }).catch(() => undefined)
}

/** Explicit seek: tells the native service a backwards position is intentional. */
export function seekBackgroundAudio(positionMs: number, durationMs: number): void {
  if (!isNativePlatform) return
  void BackgroundAudio.seek({
    id: activeSongKey,
    position: Math.max(0, Math.round(positionMs)),
    duration: Math.max(0, Math.round(durationMs))
  }).catch(() => undefined)
}

/** Native lyric/playback breadcrumbs for the in-app log report. */
export async function readNativeDiagnostics(): Promise<string[]> {
  if (!isNativePlatform) return []
  try {
    const result = await BackgroundAudio.diagnostics()
    return Array.isArray(result?.entries) ? result.entries.map(String) : []
  } catch {
    return []
  }
}

export interface BackgroundLyricLine {
  startTimeMs: number
  endTimeMs?: number
  text: string
  translation?: string
  /** 逐字时间（绝对毫秒），没有就只能是整行进度。 */
  words?: TimedLyricWord[]
}

/**
 * Publishes the loaded lyric timeline to the native media service. SuperLyric
 * compatible ROMs, ColorOS lock screens and lyricon-style consumers read it
 * from there; the service also clears the old timeline when lines is empty.
 */
export function syncBackgroundLyrics(
  track: Track | undefined,
  lines: BackgroundLyricLine[]
): void {
  if (!isNativePlatform) return
  const prepared = toNativeLyricLines(lines, Number(settingsState.lyricOffsetMs) || 0)
  const duration =
    track?.durationMs && track.durationMs > 0
      ? track.durationMs
      : prepared.length
        ? prepared[prepared.length - 1].end
        : 0
  const payload = JSON.stringify({
    // 必须和 MediaSession 的 mediaId 完全一致，否则系统 UI 无法把歌词
    // 绑到正在播放的那张播放卡上（v2.6.7 改成 trackKey 后两边不一致）。
    id: trackKey(track),
    title: track?.title ?? '',
    artist: track?.artist ?? '',
    album: track?.album ?? '',
    duration,
    enabled: settingsState.systemLyrics,
    translation: settingsState.systemLyricsTranslation,
    lines: prepared.slice(0, 500)
  })
  const wordCount = prepared.reduce((sum, line) => sum + (line.words?.length ?? 0), 0)
  logEvent(
    'info',
    'LYRIC',
    `下发系统歌词：${prepared.length} 行 / ${wordCount} 字 · 共享${settingsState.systemLyrics ? '开' : '关'}`,
    `${track?.title ?? '无曲目'} · ${track?.artist ?? ''} · duration=${duration} · ${(
      payload.length / 1024
    ).toFixed(1)}KB`
  )
  void BackgroundAudio.lyrics({ payload })
    .then(() => logEvent('info', 'LYRIC', '系统已接收歌词负载'))
    .catch((error: unknown) =>
      logEvent(
        'warn',
        'LYRIC',
        '系统歌词下发失败',
        error instanceof Error ? error.message : String(error)
      )
    )
}

export function stopBackgroundAudio(): void {
  if (!isNativePlatform) return
  void BackgroundAudio.stop().catch(() => undefined)
}

export function onMediaAction(handler: (action: string) => void): void {
  if (!isNativePlatform) return
  void BackgroundAudio.addListener('mediaAction', (data) => {
    if (data?.action) handler(data.action)
  }).catch(() => undefined)
}
