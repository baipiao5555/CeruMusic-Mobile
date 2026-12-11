import { idb } from '../storage/idb'
import { secureStore } from '../native/secureStore'
import { requestRemote, validateRemoteUrl } from './network'
import { V3IframePluginSandbox } from './v3-sandbox'
import { readV3Artifact, v3CompatManifest, type V3Artifact } from './v3'
import type { PluginHostState, PermissionDeclaration } from './host'

declare const __APP_VERSION__: string

function stable(value: any): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}'
}

function fingerprint(permission: PermissionDeclaration): string {
  return `${permission.key}:${permission.name}:${stable(permission.scope ?? {})}`
}

function randomId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * v3 host kept separate from the v2 PluginHost. It owns a v3 sandbox and only
 * exposes the adapter surface the mobile manager already uses.
 */
export class V3PluginHost {
  readonly pluginId: string
  private state: PluginHostState
  private artifact?: V3Artifact
  private manifest: any
  private sandbox?: V3IframePluginSandbox
  private methods: Record<string, string[]> = {}
  private controllers = new Map<string, Set<AbortController>>()
  private disposed = false
  private config: Record<string, any> = {}

  constructor(state: PluginHostState) {
    this.pluginId = state.pluginId
    this.state = state
    this.manifest = state.manifest
  }

  private get declarations(): PermissionDeclaration[] {
    const list = this.manifest?.permissions
    return Array.isArray(list) ? list : []
  }

  private status(key: string): 'granted' | 'denied' | 'prompt' | 'undeclared' {
    const declaration = this.declarations.find((item) => item.key === key)
    if (!declaration) return 'undeclared'
    const print = fingerprint(declaration)
    if (this.state.grants.includes(print)) return 'granted'
    if (this.state.denied.includes(print)) return 'denied'
    return 'prompt'
  }

  private async requestPermission(key: string): Promise<'granted' | 'denied' | 'prompt' | 'undeclared'> {
    const current = this.status(key)
    if (current !== 'prompt' && current !== 'denied') return current
    const declaration = this.declarations.find((item) => item.key === key)
    if (!declaration) return 'undeclared'
    let allowed = false
    if (this.state.hooks.onPermissionRequest) {
      allowed = await this.state.hooks.onPermissionRequest({
        pluginName: this.manifest?.name ?? this.pluginId,
        key: declaration.key,
        name: declaration.name,
        reason: declaration.reason ?? ''
      })
    }
    const print = fingerprint(declaration)
    this.state.grants = this.state.grants.filter((item) => item !== print)
    this.state.denied = this.state.denied.filter((item) => item !== print)
    if (allowed) this.state.grants.push(print)
    else this.state.denied.push(print)
    await this.state.saveGrants(this.state.grants, this.state.denied)
    return allowed ? 'granted' : 'denied'
  }

  async ensureReady(): Promise<void> {
    if (this.sandbox) return
    this.artifact = readV3Artifact(this.state.code)
    const original = this.artifact.header.manifest
    if (original?.manifestVersion !== 3) throw new Error('不是澜音 v3 插件')
    this.manifest = v3CompatManifest(original)
    this.config = await this.state.getConfig()
    this.sandbox = new V3IframePluginSandbox(
      (method, data) => this.rpc(method, data),
      (type, data) => this.handleSandboxEvent(type, data)
    )
    await this.sandbox.start(this.artifact)
    this.methods = Object.fromEntries(
      (this.manifest.contributes?.providers ?? []).map((provider: any) => [
        provider.id,
        Array.isArray(provider.methods) ? provider.methods : []
      ])
    )
  }

  private handleSandboxEvent(type: string, data: any): void {
    if (this.disposed) return
    if (type === 'log') {
      const level = data?.level ?? 'info'
      const prefix = `[插件 ${this.manifest?.name ?? this.pluginId}]`
      const values = data?.values ?? []
      if (level === 'error') console.error(prefix, ...values)
      else if (level === 'warn') console.warn(prefix, ...values)
      else if (level === 'debug') console.debug(prefix, ...values)
      else console.log(prefix, ...values)
      return
    }
    if (type === 'notify') {
      this.state.hooks.onNotice?.({ type: 'notify', message: String(data?.message ?? data?.content ?? ''), level: data?.level })
      return
    }
    if (type === 'state' || type === 'open-view' || type === 'close-view') {
      this.state.hooks.onNavigate?.({ ...data, type, pluginId: this.pluginId })
    }
  }

  private async rpc(method: string, data: any = {}): Promise<any> {
    if (this.disposed) throw new Error('插件已停止')
    if (method === 'permissions.query') return { status: this.status(data.key) }
    if (method === 'permissions.request') return { status: await this.requestPermission(data.key) }
    if (method === 'permissions.getGranted') {
      return this.declarations.filter((item) => this.status(item.key) === 'granted').map((item) => ({ ...item, scope: item.scope ?? {}, status: 'granted' }))
    }
    if (method === 'permissions.requestGroup') {
      const entries = this.declarations.filter((item) => !data.keys || data.keys.includes(item.key))
      for (const item of entries) await this.requestPermission(item.key)
      return {
        group: data.group,
        status: entries.every((item) => this.status(item.key) === 'granted') ? 'granted' : 'denied',
        grants: await this.rpc('permissions.getGranted')
      }
    }
    if (method === 'config.get') {
      this.config = await this.state.getConfig()
      return { ...(this.manifest.config ?? {}), ...this.config }
    }
    if (method === 'config.set') {
      this.config = { ...this.config, ...(data.values ?? data.config ?? {}) }
      await this.state.saveConfig(this.config)
      return { ...(this.manifest.config ?? {}), ...this.config }
    }
    if (method === 'http.request') {
      const permission = this.declarations.find((item) => item.name === 'network.request')
      const key = data.permissionKey ?? permission?.key
      if (key && this.status(key) !== 'granted') throw new Error('插件未获得网络访问权限')
      const url = validateRemoteUrl(String(data.url))
      const controller = new AbortController()
      const operationId = String(data.operation?.id ?? randomId())
      const controllers = this.controllers.get(operationId) ?? new Set<AbortController>()
      controllers.add(controller)
      this.controllers.set(operationId, controllers)
      const timer = setTimeout(() => controller.abort(), 60_000)
      try {
        return await requestRemote({
          url: url.href,
          method: data.method,
          headers: { ...(data.headers && typeof data.headers === 'object' ? data.headers : {}) },
          body: data.body,
          timeoutMs: data.timeoutMs,
          raw: data.raw === true,
          responseType: data.responseType === 'arraybuffer' ? 'arraybuffer' : undefined,
          signal: controller.signal
        })
      } finally {
        clearTimeout(timer)
        controllers.delete(controller)
        if (!controllers.size) this.controllers.delete(operationId)
      }
    }
    if (method === 'operations.cancel') {
      for (const controller of this.controllers.get(data.id) ?? []) controller.abort()
      return null
    }
    if (method === 'storage.get') return (await idb.get('pluginStorage', `${this.pluginId}:${data.key}`)) ?? null
    if (method === 'storage.set') {
      const serialized = JSON.stringify(data.value ?? null)
      if (serialized.length > 1024 * 1024) throw new Error('插件存储内容过大')
      await idb.set('pluginStorage', `${this.pluginId}:${data.key}`, data.value ?? null)
      return null
    }
    if (method === 'storage.delete') {
      await idb.del('pluginStorage', `${this.pluginId}:${data.key}`)
      return null
    }
    if (method === 'services.app.getInfo') {
      return { name: '澜音', version: __APP_VERSION__, platform: 'android', locale: navigator.language || 'zh-CN', theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', hostApi: '3.0.0' }
    }
    if (method === 'services.app.openExternal') {
      const url = validateRemoteUrl(String(data.args?.[0] ?? ''))
      window.open(url.href, '_blank', 'noopener')
      return null
    }
    if (method.startsWith('services.player.') || method.startsWith('services.queue.')) {
      const name = method.slice(method.lastIndexOf('.') + 1)
      const table = method.startsWith('services.player.') ? this.state.hooks.player : this.state.hooks.queue
      const fn = table?.[name]
      if (!fn) throw new Error('手机版暂不支持该播放器操作')
      return await fn(data.args ?? [])
    }
    if (method.startsWith('services.favorites.')) {
      const name = method.slice(method.lastIndexOf('.') + 1)
      const fn = this.state.hooks.favorites?.[name]
      if (!fn) throw new Error('手机版暂不支持收藏服务')
      return await fn(data.args ?? [])
    }
    if (method === 'services.history.list') return this.state.hooks.history?.() ?? []
    if (method === 'services.settings.get') return this.state.hooks.settings?.get() ?? {}
    if (method === 'services.settings.update') {
      if (!this.state.hooks.settings) throw new Error('设置服务不可用')
      return this.state.hooks.settings.update(data.args?.[0] ?? {})
    }
    if (method.startsWith('services.downloads.')) {
      const name = method.slice(method.lastIndexOf('.') + 1)
      const fn = this.state.hooks.downloads?.[name]
      if (!fn) throw new Error('手机版暂不支持该下载操作')
      return await fn(data.args ?? [])
    }
    if (method.startsWith('services.library.') || method.startsWith('library.playlists.')) {
      const name = method.slice(method.lastIndexOf('.') + 1)
      if (name === 'list') return { items: this.state.hooks.library?.list() ?? [] }
      if (name === 'getTracks' || name === 'get') {
        const id = String(data.args?.[0]?.playlistId ?? data.args?.[0]?.id ?? data.target?.id ?? data.id ?? '')
        return { items: this.state.hooks.library?.getTracks(id) ?? [] }
      }
      throw new Error('手机版暂不支持修改本地歌单')
    }
    if (method.startsWith('services.capabilities.')) {
      const requested = data.args?.[0] ?? data.service ?? data.name ?? data.id
      const services = [
        { service: 'app', methods: ['getInfo', 'openExternal'] },
        { service: 'player', methods: ['getState', 'play', 'pause', 'next', 'previous', 'seek', 'setVolume', 'setMode'] },
        { service: 'queue', methods: ['get', 'append', 'replace', 'remove', 'reorder'] },
        { service: 'favorites', methods: ['contains', 'add', 'remove'] },
        { service: 'history', methods: ['list'] },
        { service: 'downloads', methods: ['list', 'create', 'pause', 'resume', 'cancel', 'retry', 'reveal'] }
      ]
      if (method.endsWith('.list')) return services.map((item) => ({ ...item, version: '1.0.0', available: true, permissionGroups: [] }))
      return services.find((item) => item.service === requested) ?? { service: requested, available: false }
    }
    if (method === 'ui.toast') {
      this.state.hooks.onNotice?.({ type: 'toast', message: String(data.message ?? data.data ?? ''), level: data.level })
      return null
    }
    if (method === 'ui.notifications.show') {
      this.state.hooks.onNotice?.({ type: 'notify', message: String(data.message ?? data.content ?? ''), level: data.level })
      return null
    }
    if (method === 'ui.navigation.open') {
      this.state.hooks.onNavigate?.({ type: 'navigate', request: data })
      return null
    }
    if (method.startsWith('ui.dialogs.') || method.startsWith('ui.progress.')) return null
    if (method === 'ui.setState') return null
    if (method === 'services.clipboard.readText') {
      try { return await navigator.clipboard.readText() } catch { return '' }
    }
    if (method === 'services.clipboard.writeText') {
      await navigator.clipboard.writeText(String(data.args?.[0] ?? ''))
      return null
    }
    if (method.startsWith('sockets.')) throw new Error('手机版暂不支持插件实时连接')
    if (method.startsWith('guests.')) throw new Error('手机版暂不支持子插件')
    throw new Error('手机版暂不支持该插件接口: ' + method)
  }

  getManifest(): any { return this.manifest }
  getProviderMethods(): Record<string, string[]> { return this.methods }
  getProviderIconUrls(): Record<string, string> { return {} }
  getConfigDefaults(): Record<string, any> { return this.manifest?.config && typeof this.manifest.config === 'object' ? this.manifest.config : {} }
  getConfigSchema(): any[] { return [] }

  async invokeProvider(providerId: string, method: string, args: any[] = [], signal?: AbortSignal): Promise<any> {
    if (!this.sandbox) throw new Error('插件未启动')
    return this.sandbox.invoke('provider', providerId, method, args, signal)
  }

  async invokeAction(actionId: string, input: any = {}, signal?: AbortSignal): Promise<any> {
    if (!this.sandbox) throw new Error('插件未启动')
    return this.sandbox.invoke('action', actionId, '', [input], signal)
  }

  async importPlaylist(_importerId: string, _target: any, _cursor?: string, _limit?: number): Promise<any> {
    throw new Error('澜音 v3 歌单导入暂未接入手机版')
  }

  getAccountSurface(_accountId?: string): any {
    throw new Error('澜音 v3 账号页暂未接入手机版')
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    this.sandbox?.dispose()
    this.sandbox = undefined
    for (const controllers of this.controllers.values()) for (const controller of controllers) controller.abort()
    this.controllers.clear()
    await secureStore.clearNamespace('plugin.v3.' + this.pluginId).catch(() => undefined)
  }
}
