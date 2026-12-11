import { Capacitor } from '@capacitor/core'
import { allProviders, invokeProvider, type ProviderHandle } from '../plugin/manager'
import { playbackQualityCandidates } from '../quality'
import { localAudioUrl, openAudioStream } from '../cache/audioCache'
import type { Track } from '../track'
import { isWebDavTrack, resolveWebDavTrackSource } from '../sync/webdavMedia'

export function providerForTrack(track: Track): ProviderHandle | undefined {
  const all = allProviders(true)
  const exact = all.find(p => p.providerId === track.providerId && p.pluginId === track.pluginId)
  if (exact) return exact
  // Imported playlists keep the old plugin id after that plugin is disabled or
  // uninstalled. Another running plugin for the same platform can still resolve
  // the same provider track, so prefer the configured owner and then any other
  // running source before giving up with "音源插件未启用".
  return allProviders().find(p => p.providerId === track.providerId)
    || all.find(p => p.providerId === track.providerId)
}

export interface TrackSource {
  url: string
  headers?: Record<string, string>
  quality?: string
  release?: () => void
}

/** Intersect the owning source capabilities with the song, never advertise unsupported tiers. */
export function trackQualityCandidates(track: Track, requested = ''): Array<string | undefined> {
  const provider = providerForTrack(track)
  if (!provider) throw new Error('音源插件未启用')
  const order = provider.qualities.length ? provider.qualities : track.qualities
  const available = provider.qualities.length && track.qualities.length ? provider.qualities.filter(q => track.qualities.includes(q)) : track.qualities.length ? track.qualities : provider.qualities
  if (order.length && track.qualities.length && !available.length) throw new Error('歌曲与音源没有共同支持的音质')
  return playbackQualityCandidates(order, available, requested)
}
/** Auto URL acquisition falls back too, so download and playback do not have conflicting rules. */
export async function resolveTrackSource(track: Track, requestedQuality = '', signal?: AbortSignal): Promise<TrackSource> {
  signal?.throwIfAborted()
  if (isWebDavTrack(track)) return resolveWebDavTrackSource(track)
  if (track.pluginId === 'local') {
    if (track.localPath) return { url: Capacitor.convertFileSrc(track.localPath), quality:'local' }
    const url = await localAudioUrl(track.id)
    if (!url) throw new Error('本机音乐服务没有启动')
    return { url, quality:'local' }
  }
  const provider = providerForTrack(track)
  if (!provider) throw new Error('音源插件未启用')
  let failure: unknown
  for (const quality of trackQualityCandidates(track, requestedQuality)) {
    signal?.throwIfAborted()
    try {
      const result = await invokeProvider(provider, 'tracks.resolve', [hydratedRef(track), quality], signal)
      signal?.throwIfAborted()
      if (!result?.ok || typeof result.url !== 'string' || !result.url) throw new Error(result?.error?.message || '无法获取播放地址')
      return { url: result.url, headers: result.requestHeaders, quality }
    } catch (error) { signal?.throwIfAborted(); failure = error }
  }
  throw failure || new Error('没有可用的音质')
}

/**
 * Portable/imported tracks may not retain private plugin payloads. Give the
 * plugin adapter enough display metadata to rebuild the provider item instead
 * of receiving an empty object and failing with an upstream 500.
 */
function hydratedRef(track: Track): any {
  const data = (track.ref as any)?.data
  if (data?.musicfree && typeof data.musicfree === 'object') return track.ref
  return {
    ...track.ref,
    data: {
      ...(data && typeof data === 'object' ? data : {}),
      hydration: {
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationMs: track.durationMs,
        artwork: track.artwork
      }
    }
  }
}
export async function playableSource(track: Track, requestedQuality = '', signal?: AbortSignal): Promise<TrackSource> {
  const source = await resolveTrackSource(track, requestedQuality, signal)
  signal?.throwIfAborted()
  if (!source.headers || !Object.keys(source.headers).length) return source
  if (Capacitor.isNativePlatform()) return { ...source, ...await openAudioStream(source.url, source.headers, signal) }
  // The browser runner cannot stream a custom-header request into an <audio> element.
  const response = await fetch(source.url, { headers: source.headers, signal })
  if (!response.ok) throw new Error('音频下载失败: HTTP ' + response.status)
  const blob = await response.blob()
  signal?.throwIfAborted()
  const url = URL.createObjectURL(blob)
  return { ...source, url, release: () => URL.revokeObjectURL(url) }
}
