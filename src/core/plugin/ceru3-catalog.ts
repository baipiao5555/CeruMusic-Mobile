import { reactive } from 'vue'
import { distributionState, repositoryUrl, requestRepository, type CatalogLine } from './distribution'
import seed from './ceru3-seed.json'
import type { CatalogItem } from './catalog'

/**
 * v3 catalog is parsed separately from the v2 and LX lists. A v3 file must
 * live under `ceru-plugins/v3/` and is installed through the v3 parser only.
 */
const KEY = 'ceru.ceru3.catalog.v1'
const COMMON = new Set(['qq', 'kuwo', 'kugou', 'netease', 'migu', 'qishui', 'bilibili'])

export function parseCeru3Catalog(input: any, line: CatalogLine = distributionState.line): CatalogItem[] {
  if (!Array.isArray(input?.plugins) || input.plugins.length > 1000) throw new Error('澜音 v3 目录格式不正确')
  const ids = new Set<string>()
  return input.plugins.map((plugin: any) => {
    if (
      typeof plugin?.id !== 'string' || !plugin.id || plugin.id.length > 160 || ids.has(plugin.id) ||
      typeof plugin.name !== 'string' || !plugin.name || plugin.name.length > 160 ||
      typeof plugin.version !== 'string' ||
      !/^v3\/[a-zA-Z0-9_.-]+\.ceru\.js$/.test(plugin.file || '')
    ) {
      throw new Error('澜音 v3 条目缺少有效名称、ID、版本或文件；保留上次目录')
    }
    ids.add(plugin.id)
    const slug = plugin.id.replace(/^ceru\./, '')
    const category = COMMON.has(slug)
      ? '常用音乐'
      : /^dj/i.test(plugin.category || '') || /dj|mix|dianyinge|edm/i.test(slug)
        ? 'DJ电音'
        : plugin.category === 'radio' || /ximalaya|qingting|radio|fm|ting|cctv|xiangsheng|fanqie|lrts|maoe/i.test(slug)
          ? '听书电台'
          : '其他'
    return {
      key: 'ceru3:' + plugin.id,
      manifestId: plugin.id,
      name: plugin.name,
      version: plugin.version,
      author: String(plugin.author || ''),
      description: String(plugin.description || '').slice(0, 2000),
      category,
      format: 'ceru3' as const,
      url: repositoryUrl('ceru-plugins/' + plugin.file, line)
    }
  })
}

export const ceru3CatalogState = reactive({
  items: parseCeru3Catalog(seed),
  loading: false,
  error: '',
  cachedAt: 0
})

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
  if (saved?.data) {
    ceru3CatalogState.items = parseCeru3Catalog(saved.data, distributionState.line)
    ceru3CatalogState.cachedAt = Number(saved.time) || 0
  }
} catch { /* The packaged fallback remains available. */ }

export async function refreshCeru3Catalog(
  force = false,
  line: CatalogLine = distributionState.line
): Promise<void> {
  if (ceru3CatalogState.loading || (!force && Date.now() - ceru3CatalogState.cachedAt < 6 * 3600_000)) return
  ceru3CatalogState.loading = true
  ceru3CatalogState.error = ''
  try {
    const result = await requestRepository('ceru-list-v3.json', { line })
    if (result.status < 200 || result.status >= 300) throw new Error('澜音 v3 目录获取失败：HTTP ' + result.status)
    const data = typeof result.body === 'string' ? JSON.parse(result.body) : result.body
    const items = parseCeru3Catalog(data, line)
    const time = Date.now()
    localStorage.setItem(KEY, JSON.stringify({ data, time, line }))
    ceru3CatalogState.items = items
    ceru3CatalogState.cachedAt = time
  } catch (error: any) {
    ceru3CatalogState.error = (error?.message || '澜音 v3 目录刷新失败') + '；保留上次有效目录'
  } finally {
    ceru3CatalogState.loading = false
  }
}
