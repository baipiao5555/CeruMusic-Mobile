import type { V3Artifact } from './v3'

type RpcHandler = (method: string, data: any) => Promise<any>
type SandboxEvent = (type: string, data: any) => void

interface PendingCall {
  resolve: (value: any) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

let runtimePromise: Promise<string> | undefined
let catalogPromise: Promise<any> | undefined

function randomId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

/** Vue reactive proxies cannot be structured-cloned; send plain JSON-compatible data. */
function cloneValue(value: any): any {
  if (value === null || typeof value !== 'object') return value
  if (value instanceof ArrayBuffer) return value
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  if (Array.isArray(value)) return value.map(cloneValue)
  if (value instanceof Date) return new Date(value.getTime())
  const copy: Record<string, any> = {}
  for (const key of Object.keys(value)) copy[key] = cloneValue(value[key])
  return copy
}

function loadRuntime(): Promise<string> {
  runtimePromise ??= fetch('/plugin-runtime/v3/sandbox.js').then((response) => {
    if (!response.ok) throw new Error('澜音 v3 运行时未准备')
    return response.text()
  }).catch((error) => {
    runtimePromise = undefined
    throw error
  })
  return runtimePromise
}

function loadCatalog(): Promise<any> {
  catalogPromise ??= fetch('/plugin-runtime/v3/catalog.json').then((response) => {
    if (!response.ok) throw new Error('澜音 v3 图标目录未准备')
    return response.json()
  }).catch((error) => {
    catalogPromise = undefined
    throw error
  })
  return catalogPromise
}

function buildDocument(runtime: string, entries: string[]): string {
  const entryList = entries.map((code) => `(${code})`).join(',')
  const bootstrap = `(0,eval)(new TextDecoder().decode(Uint8Array.from(atob('${encodeBase64(runtime)}'),function(c){return c.charCodeAt(0)})));window.__ceruStart([${entryList}]);`
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; img-src data: blob: https:; worker-src blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"></head><body><script>${bootstrap.replace(/<\/script/gi, '<\\/script')}</script></body></html>`
}

/**
 * Browser-side v3 sandbox. It runs the official v3 sandbox bundle in an
 * iframe and keeps the v2 iframe/worker runtime untouched.
 */
export class V3IframePluginSandbox {
  private iframe?: HTMLIFrameElement
  private generation = randomId()
  private pending = new Map<string, PendingCall>()
  private disposed = false
  private messageHandler?: (event: MessageEvent) => void

  constructor(
    private rpc: RpcHandler,
    private event: SandboxEvent
  ) {}

  async start(artifact: V3Artifact): Promise<void> {
    const manifest = artifact.header.manifest
    const entryId = manifest.entry?.logic?.module
    const entryCode = entryId ? artifact.modules?.[entryId] : undefined
    if (typeof entryCode !== 'string') throw new Error('澜音 v3 插件缺少逻辑入口')
    const [runtime, catalog] = await Promise.all([loadRuntime(), loadCatalog()])

    const iframe = document.createElement('iframe')
    iframe.setAttribute('sandbox', 'allow-scripts')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.tabIndex = -1
    iframe.style.cssText =
      'position:fixed;left:-10000px;top:-10000px;width:2px;height:2px;border:0;opacity:0;pointer-events:none'
    iframe.srcdoc = buildDocument(runtime, [entryCode])
    this.iframe = iframe

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        this.dispose()
        reject(new Error('澜音 v3 插件启动超时'))
      }, 30_000)

      const onMessage = (event: MessageEvent) => {
        if (!this.iframe || event.source !== this.iframe.contentWindow) return
        const message = event.data
        if (!message || typeof message !== 'object') return
        if (message.generation && message.generation !== this.generation) return
        const { type, data } = message
        try {
          if (type === 'ready') {
            this.post('init', {
              generation: this.generation,
              kind: 'logic',
              mode: 'production',
              manifest,
              resources: artifact.resources,
              catalog
            })
            return
          }
          if (type === 'active') {
            clearTimeout(timer)
            resolve()
            return
          }
          if (type === 'failed') {
            clearTimeout(timer)
            cleanup()
            const error = new Error(String(data?.message || '澜音 v3 插件运行失败'))
            this.dispose()
            reject(error)
            return
          }
          if (type === 'rpc') {
            void this.rpc(String(data.method), data.data).then(
              (value) => this.post('rpc-result', { id: data.id, value }),
              (error) =>
                this.post('rpc-result', {
                  id: data.id,
                  error: error instanceof Error ? error.message : '插件请求失败'
                })
            )
            return
          }
          if (type === 'invoke-result') {
            const call = this.pending.get(data.id)
            if (!call) return
            this.pending.delete(data.id)
            clearTimeout(call.timer)
            data.error ? call.reject(new Error(String(data.error))) : call.resolve(data.value)
            return
          }
          this.event(type, data)
        } catch (error) {
          clearTimeout(timer)
          cleanup()
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      }

      const cleanup = () => {
        window.removeEventListener('message', onMessage)
        if (this.messageHandler === onMessage) this.messageHandler = undefined
      }

      this.messageHandler = onMessage
      window.addEventListener('message', onMessage)
      document.body.appendChild(iframe)
    })
  }

  private post(type: string, data: any): void {
    this.iframe?.contentWindow?.postMessage(
      { type, data: cloneValue(data), generation: this.generation },
      '*'
    )
  }

  async send(type: string, data: any): Promise<void> {
    if (!this.iframe || this.disposed) return
    this.post(type, data)
  }

  invoke(
    kind: string,
    target: string,
    method: string,
    args: any[],
    signal?: AbortSignal,
    operationId?: string
  ): Promise<any> {
    const id = operationId ?? randomId()
    return new Promise((resolve, reject) => {
      if (!this.iframe || this.disposed) {
        reject(new Error('插件未运行'))
        return
      }
      const cancel = () => {
        void this.send('cancel', { id })
        finish()
        reject(new Error('操作已取消'))
      }
      const finish = () => {
        clearTimeout(timer)
        this.pending.delete(id)
        signal?.removeEventListener('abort', cancel)
      }
      const timer = setTimeout(cancel, 120_000)
      this.pending.set(id, {
        resolve: (value) => {
          finish()
          resolve(value)
        },
        reject: (error) => {
          finish()
          reject(error)
        },
        timer
      })
      signal?.addEventListener('abort', cancel, { once: true })
      if (signal?.aborted) {
        cancel()
        return
      }
      this.post('invoke', { id, kind, target, method, args })
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.messageHandler) {
      window.removeEventListener('message', this.messageHandler)
      this.messageHandler = undefined
    }
    try {
      this.post('dispose', {})
    } catch {}
    for (const call of this.pending.values()) {
      clearTimeout(call.timer)
      call.reject(new Error('插件已停止'))
    }
    this.pending.clear()
    this.iframe?.remove()
    this.iframe = undefined
  }
}
