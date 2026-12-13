import type { LyricLine } from '../playback/player'
import type { Track } from '../track'

export interface LyricOverride {
  source: string
  lines: LyricLine[]
  title?: string
  artist?: string
  album?: string
  savedAt: number
}

const KEY = 'ceru.lyric-overrides.v1'
const MAX_ENTRIES = 120
const MAX_LINES = 500
const map = new Map<string, LyricOverride>()
let loaded = false

export function lyricOverrideKey(track: Pick<Track, 'pluginId' | 'providerId' | 'id' | 'title' | 'artist'>): string {
  return [track.pluginId || '', track.providerId || '', track.id || '', track.title || '', track.artist || ''].join('\u0000')
}

function ensureLoaded(): void {
  if (loaded) return
  loaded = true
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    if (!raw || typeof raw !== 'object') return
    for (const [key, value] of Object.entries<any>(raw)) {
      if (!value || !Array.isArray(value.lines) || !value.lines.length) continue
      map.set(key, value as LyricOverride)
    }
  } catch {}
}

function persist(): void {
  try {
    while (map.size > MAX_ENTRIES) {
      const oldest = map.keys().next().value
      if (!oldest) break
      map.delete(oldest)
    }
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(map)))
  } catch {
    // Storage can be full; the in-memory choice still applies for this session.
  }
}

export function getLyricOverride(track: Track): LyricOverride | undefined {
  ensureLoaded()
  return map.get(lyricOverrideKey(track))
}

export function hasLyricOverride(track: Track): boolean {
  return Boolean(getLyricOverride(track))
}

export function setLyricOverride(track: Track, result: Omit<LyricOverride, 'savedAt'>): LyricOverride {
  ensureLoaded()
  const value: LyricOverride = {
    ...result,
    lines: result.lines.slice(0, MAX_LINES),
    savedAt: Date.now()
  }
  map.set(lyricOverrideKey(track), value)
  persist()
  return value
}

export function clearLyricOverride(track: Track): void {
  ensureLoaded()
  if (map.delete(lyricOverrideKey(track))) persist()
}
