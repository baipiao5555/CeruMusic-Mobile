import { readPluginArtifact } from '@shiqianjiang/ceru-plugin-core'
import { sha256Hex } from '../storage/idb'
import { knownCatalogManifests } from './catalogManifests'
import { inspectLxPlugin } from './lx'
import { adaptMusicFreeCode, musicFreeSnapshots } from './musicfree'
import { inspectV3Plugin, isV3Plugin } from './v3'

export type PluginFormat = 'ceru' | 'ceru3' | 'lx' | 'musicfree'
export type ImportFormat = PluginFormat | 'auto'

export interface PreparedPlugin {
  code: string
  manifest: any
  format: PluginFormat
}

const formatLabel: Record<PluginFormat, string> = {
  ceru: '澜音 v2',
  ceru3: '澜音 v3',
  lx: '洛雪 LX',
  musicfree: 'MusicFree'
}

/** Static detection only; no plugin code is executed during import. */
export function detectPluginFormat(code: string): PluginFormat | 'unknown' {
  const text = String(code ?? '')
  if (isV3Plugin(text)) return 'ceru3'
  if (/\bexports\s*\.\s*manifest\s*=/.test(text)) return 'ceru'
  if (inspectLxPlugin(text)) return 'lx'
  return 'unknown'
}

/**
 * Per-format preparation. Each branch validates only its own format so a
 * change to one parser cannot silently reinterpret another format's file.
 */
export async function preparePluginSource(
  input: string,
  options: { sourceName?: string; format?: ImportFormat; version?: string } = {}
): Promise<string> {
  const format = options.format ?? 'auto'
  const code = String(input ?? '').replace(/^\uFEFF/, '').trim()
  if (!code) throw new Error('插件文件内容为空')

  if (format === 'lx') {
    if (!inspectLxPlugin(code)) throw new Error('所选格式为洛雪 LX，但文件缺少 @name 注释头')
    return code
  }

  if (format === 'ceru3') {
    if (inspectLxPlugin(code)) throw new Error('所选格式为澜音 v3，但文件是洛雪 LX 脚本')
    if (!isV3Plugin(code)) throw new Error('所选格式为澜音 v3，但文件没有 manifestVersion 3 声明')
    return code
  }

  if (format === 'ceru') {
    if (inspectLxPlugin(code)) throw new Error('所选格式为澜音 v2，但文件是洛雪 LX 脚本')
    if (isV3Plugin(code)) throw new Error('所选格式为澜音 v2，但文件是澜音 v3 插件')
    const hash = await sha256Hex(code)
    if (!/\bexports\s*\.\s*manifest\s*=/.test(code) && !knownCatalogManifests[hash]) {
      throw new Error('所选格式为澜音 v2，但文件没有声明 exports.manifest')
    }
    return normalizeCeru(code, hash)
  }

  if (format === 'musicfree') {
    if (/\bexports\s*\.\s*manifest\s*=/.test(code)) throw new Error('所选格式为 MusicFree，但文件是澜音 v2 插件')
    if (isV3Plugin(code)) throw new Error('所选格式为 MusicFree，但文件是澜音 v3 插件')
    if (inspectLxPlugin(code)) throw new Error('所选格式为 MusicFree，但文件是洛雪 LX 脚本')
    const hash = await sha256Hex(code)
    const prepared = await adaptMusicFreeCode(code, musicFreeSnapshots[hash], options.sourceName, options.version)
    if (!prepared) throw new Error('所选格式为 MusicFree，但文件没有可读取的 platform/version 导出')
    return prepared
  }

  const hash = await sha256Hex(code)
  if (isV3Plugin(code)) return code
  const knownMusicFree = musicFreeSnapshots[hash]
  if (knownMusicFree) return (await adaptMusicFreeCode(code, knownMusicFree, options.sourceName, options.version))!
  if (knownCatalogManifests[hash]) return normalizeCeru(code, hash)
  // A declared Ceru or LX file must never be reinterpreted as an unknown
  // MusicFree script merely because its URL ends in .js.
  const declaredCeru = /\bexports\s*\.\s*manifest\s*=/.test(code)
  const declaredLx = Boolean(inspectLxPlugin(code))
  const repositoryCeru = /(?:^|\/)ceru-plugins\/[\w.-]+\.ceru\.js(?:[?#]|$)/.test(options.sourceName || '')
  if (declaredCeru || declaredLx || repositoryCeru) return code
  return (await adaptMusicFreeCode(code, undefined, options.sourceName, options.version)) || code
}

function normalizeCeru(code: string, hash: string): string {
  const manifest = knownCatalogManifests[hash]
  if (!manifest) return code
  return 'exports.manifest = ' + JSON.stringify(manifest) + ';\n' +
    'exports.activate = function(core) {\nvar compatExports = {}; var compatModule = { exports: compatExports };\n' +
    '(function(exports, module) {\n' + code + '\n})(compatExports, compatModule);\n' +
    'var activate = compatModule.exports.activate || compatExports.activate;\n' +
    'if (typeof activate !== "function") throw new Error("插件缺少 activate");\nreturn activate(core);\n};\n'
}

/**
 * Inspect an already prepared file. Explicit import formats are enforced here
 * as a second check, not inferred from a helpful file extension.
 */
export function inspectPreparedPlugin(code: string, expected?: ImportFormat): PreparedPlugin {
  const text = String(code ?? '')
  let lastError: unknown
  try {
    const manifest: any = readPluginArtifact(text).header.manifest
    const format: PluginFormat = manifest?.id?.startsWith('musicfree.')
      ? 'musicfree'
      : manifest?.format === 'lx' ? 'lx' : 'ceru'
    assertExpected(format, expected, lastError)
    return { code, manifest, format }
  } catch (error) {
    lastError = error
  }
  if (isV3Plugin(text)) {
    const manifest = inspectV3Plugin(text)
    assertExpected('ceru3', expected, lastError)
    return { code, manifest, format: 'ceru3' }
  }
  const lx = inspectLxPlugin(text)
  if (lx) {
    assertExpected('lx', expected, lastError)
    return { code, manifest: lx, format: 'lx' }
  }
  throw lastError instanceof Error ? lastError : new Error('无法识别插件文件')
}

function assertExpected(actual: PluginFormat, expected: ImportFormat | undefined, _cause?: unknown): void {
  if (!expected || expected === 'auto' || expected === actual) return
  throw new Error(`文件实际是${formatLabel[actual]}，与所选的${formatLabel[expected as PluginFormat]}不一致`)
}
