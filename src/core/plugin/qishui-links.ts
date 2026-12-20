import { requestRemote, validateRemoteUrl } from './network'

const QISHUI_URL_RE = /(?:https?:\/\/)?(?:(?:[a-z0-9-]+\.)*(?:qishui\.douyin\.com|music\.douyin\.com|v\.douyin\.com|qishui\.com)|(?:www\.)?douyin\.com\/qishui\/)[^\s<>"'，。！？；（）【】]*/i
const TRAILING_PUNCT_RE = /[)\]）】,，。;；!！?？"'”’]+$/

function isQishuiHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === 'qishui.douyin.com'
    || host === 'music.douyin.com'
    || host === 'v.douyin.com'
    || host === 'qishui.com'
    || host.endsWith('.qishui.com')
    || host === 'www.douyin.com'
    || host === 'douyin.com'
}

export function extractQishuiPlaylistId(value: string): string | undefined {
  const text = String(value || '')
  const fromParam = text.match(/[?&#](?:playlist_id|playlistId|id)=(\d{4,20})/i)?.[1]
  if (fromParam) return fromParam
  const fromPath = text.match(/\/(?:share\/)?playlist\/(\d{4,20})/i)?.[1]
  if (fromPath) return fromPath
  return text.match(/\b(\d{16,20})\b/)?.[1]
}

function extractQishuiUrl(value: string): string | undefined {
  const match = String(value || '').match(QISHUI_URL_RE)?.[0]
  if (!match) return undefined
  const trimmed = match.replace(TRAILING_PUNCT_RE, '')
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

/**
 * Normalize Qishui/Douyin playlist share text before handing it to a plugin.
 * Some plugins reject bare hosts and v.douyin.com / qishui.com short links, so
 * resolve those to a canonical playlist URL or numeric playlist ID first.
 */
export async function prepareQishuiPlaylistInput(raw: string): Promise<string[]> {
  const text = String(raw || '').trim()
  if (!text) return []
  if (/^\d{4,20}$/.test(text)) return [text]
  const extracted = extractQishuiUrl(text)
  if (!extracted) return []
  const candidates: string[] = []
  const directId = extractQishuiPlaylistId(extracted)
  if (directId) candidates.push(directId)

  let parsed: URL | undefined
  try { parsed = validateRemoteUrl(extracted) } catch { parsed = undefined }
  const needsResolve = Boolean(parsed && isQishuiHost(parsed.hostname)
    && (!directId || parsed.hostname === 'v.douyin.com' || parsed.pathname.includes('/s/')))
  if (needsResolve && parsed) {
    try {
      const response = await requestRemote({
        url: parsed.href,
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36' },
        timeoutMs: 15_000,
        raw: true
      })
      const finalUrl = response.url || ''
      if (finalUrl) {
        const finalId = extractQishuiPlaylistId(finalUrl)
        if (finalId) candidates.push(finalId)
        candidates.push(finalUrl)
      }
      const body = typeof response.body === 'string' ? response.body : ''
      const bodyId = body.match(/[?&"](?:playlist_id|playlistId)"?\s*[:=]\s*"?(\d{4,20})/i)?.[1]
        || body.match(/\b(\d{16,20})\b/)?.[1]
      if (bodyId) candidates.push(bodyId)
    } catch {
      // Keep the extracted URL; the plugin may still resolve the short link.
    }
  }
  candidates.push(extracted)
  return candidates.filter((item, index, list) => Boolean(item) && list.indexOf(item) === index)
}
