import { reactive } from 'vue'
import {
  distributionState,
  repositoryPathFromAnyUrl,
  repositoryUrl,
  requestRepository,
  type CatalogLine
} from './distribution'
import type { CatalogItem } from './catalog'

/**
 * LX sources have their own small catalog (`lx-list.json`). Keeping this
 * parser separate from the Ceru catalog and MusicFree subscription parser is
 * deliberate: upstream changes one format without invalidating the others.
 */
const KEY = 'ceru.lx.catalog.v1'

export function parseLxCatalog(input: any, line: CatalogLine = distributionState.line): CatalogItem[] {
  if (!Array.isArray(input?.plugins) || input.plugins.length > 1000) throw new Error('LX 音源目录格式不正确')
  const seen = new Set<string>()
  return input.plugins.map((item: any) => {
    if (typeof item?.name !== 'string' || !item.name || typeof item?.version !== 'string' || typeof item?.url !== 'string') {
      throw new Error('LX 目录条目缺少名称、版本或链接')
    }
    const name = item.name.trim().slice(0, 160)
    const author = String(item.author || '').trim().slice(0, 160)
    const manifestId = `lx:${author}:${name}`
    if (seen.has(manifestId)) throw new Error('LX 目录存在重复音源 ID')
    seen.add(manifestId)
    const path = repositoryPathFromAnyUrl(item.url)
    const url = path ? repositoryUrl(path, line) : String(item.url).trim()
    if (!/^https?:\/\//i.test(url)) throw new Error('LX 目录链接必须是 HTTP(S)')
    return {
      key: 'lx:' + name,
      manifestId,
      name,
      version: item.version.trim().slice(0, 40),
      author,
      description: String(item.description || '').slice(0, 2000),
      category: '常用音乐',
      format: 'lx' as const,
      url
    }
  })
}

export const lxCatalogState = reactive({
  items: [{
    key: 'lx:五源合一',
    manifestId: 'lx:研发1号:五源合一',
    name: '五源合一',
    version: '1.6.4',
    author: '研发1号',
    description: 'QQ音乐 / 网易云 / 酷狗 / 酷我 / 咪咕 五源合一的洛雪 LX 自定义源',
    category: '常用音乐',
    format: 'lx' as const,
    url: repositoryUrl('plugins/lx.plugin.js', distributionState.line)
  } as CatalogItem],
  loading: false,
  error: '',
  cachedAt: 0
})

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
  if (saved?.data) {
    lxCatalogState.items = parseLxCatalog(saved.data, distributionState.line)
    lxCatalogState.cachedAt = Number(saved.time) || 0
  }
} catch { /* The packaged fallback remains available. */ }

export async function refreshLxCatalog(
  force = false,
  line: CatalogLine = distributionState.line
): Promise<void> {
  if (lxCatalogState.loading || (!force && Date.now() - lxCatalogState.cachedAt < 6 * 3600_000)) return
  lxCatalogState.loading = true
  lxCatalogState.error = ''
  try {
    const result = await requestRepository('lx-list.json', { line })
    if (result.status < 200 || result.status >= 300) throw new Error('LX 目录获取失败：HTTP ' + result.status)
    const data = typeof result.body === 'string' ? JSON.parse(result.body) : result.body
    const items = parseLxCatalog(data, line)
    const time = Date.now()
    localStorage.setItem(KEY, JSON.stringify({ data, time }))
    lxCatalogState.items = items
    lxCatalogState.cachedAt = time
  } catch (error: any) {
    lxCatalogState.error = (error?.message || 'LX 目录刷新失败') + '；保留上次有效目录'
  } finally {
    lxCatalogState.loading = false
  }
}
