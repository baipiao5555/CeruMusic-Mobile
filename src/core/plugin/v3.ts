import { readArtifact } from '@ceru-v3/issuer'

/**
 * 澜音 v3 artifacts have a different manifest and runtime contract. This
 * module is intentionally separate from the v2 parser: v3 files are never
 * fed to the v2 core, and a v2 file can never be mistaken for v3.
 */
export interface V3Artifact {
  header: { manifest: any }
  modules: Record<string, string>
  resources: Record<string, any>
}

const PROTOCOL_METHODS: Record<string, string[]> = {
  'music.search@1': ['tracks.search'],
  'music.resolve@1': ['tracks.resolve'],
  'music.lyrics@1': ['tracks.lyrics'],
  'music.artwork@1': ['tracks.artwork'],
  'music.suggest@1': ['tracks.suggest'],
  'music.hotSearch@1': ['tracks.hotSearch'],
  'music.charts@1': ['charts.list', 'charts.getTracks'],
  'music.playlists@1': ['playlists.categories', 'playlists.search', 'playlists.list', 'playlists.get'],
  'sharing.describe@1': ['sharing.describe']
}

export function readV3Artifact(code: string): V3Artifact {
  return readArtifact(code) as V3Artifact
}

/** Static/header detection only; plugin logic is never executed here. */
export function isV3Plugin(code: string): boolean {
  try {
    return readV3Artifact(code).header.manifest?.manifestVersion === 3
  } catch {
    const text = String(code ?? '')
    return /\bexports\s*\.\s*manifest\s*=/.test(text) && /\bmanifestVersion\s*:\s*3\b/.test(text)
  }
}

export function v3ProviderMethods(provider: any): string[] {
  const declared = Array.isArray(provider?.methods) ? provider.methods : []
  const mapped = (provider?.protocols ?? []).flatMap((protocol: string) => PROTOCOL_METHODS[protocol] ?? [])
  return [...new Set([...declared, ...mapped])]
}

/**
 * Convert the v3 declaration into the shape the existing mobile UI already
 * understands. The original v3 fields are kept so nothing is lost.
 */
export function v3CompatManifest(manifest: any): any {
  const providers = (manifest.provides?.providers ?? []).map((provider: any) => ({
    ...provider,
    methods: v3ProviderMethods(provider)
  }))
  return {
    ...manifest,
    format: 'ceru3',
    permissions: manifest.uses?.permissions ?? [],
    contributes: {
      providers,
      commands: (manifest.provides?.actions ?? []).map((action: any) => ({
        id: action.id,
        action: action.id,
        title: action.title,
        description: action.description
      })),
      playlistImporters: manifest.provides?.importers ?? [],
      lyricConverters: manifest.provides?.lyricConverters ?? [],
      accountItems: manifest.provides?.accounts ?? [],
      homeSections: manifest.ui?.homeSections ?? []
    },
    modules: {
      logic: manifest.entry?.logic ? { entry: manifest.entry.logic.module } : undefined,
      surfaces: manifest.entry?.views ?? []
    }
  }
}

export function inspectV3Plugin(code: string): any {
  const artifact = readV3Artifact(code)
  const manifest = artifact.header.manifest
  if (manifest?.manifestVersion !== 3) throw new Error('所选格式为澜音 v3，但文件不是 manifestVersion 3 插件')
  return v3CompatManifest(manifest)
}
