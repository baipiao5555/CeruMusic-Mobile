import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { webcrypto } from 'node:crypto'

const root = path.resolve(process.env.CERU_AUTH_SOURCE_ROOT || path.join(import.meta.dirname, '..'))
const require = createRequire(path.join(process.env.CERU_DEPENDENCY_ROOT || root, 'package.json'))
const ts = require('typescript')
const source = fs.readFileSync(path.join(root, 'src/core/auth.ts'), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText
const checks = []

const jwt = sub => 'synthetic.' + Buffer.from(JSON.stringify({ sub, iss: 'https://auth.shiqianjiang.cn/oidc' })).toString('base64url') + '.synthetic'
const tokens = (sub, nonce) => ({
  access_token: 'synthetic-' + sub,
  refresh_token: 'synthetic-refresh-' + sub,
  id_token: 'synthetic.' + Buffer.from(JSON.stringify({ sub, iss: 'https://auth.shiqianjiang.cn/oidc', ...(nonce ? { nonce } : {}) })).toString('base64url') + '.synthetic',
  expires_in: 3600
})
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

function environment(options = {}) {
  const storage = new Map()
  if (options.seedSession) {
    storage.set('ceru.auth.oidc.v2', JSON.stringify({
      accessToken: 'synthetic-A', refreshToken: 'synthetic-refresh-A', expiresAt: 0, idToken: jwt('A'), user: { sub: 'A' }
    }))
  }
  let persisted = options.persisted || null
  let openAuthCalls = 0
  let openCalls = 0
  let consumeCalls = 0
  let clearCalls = 0
  const requests = []
  const opened = []
  const exports = {}
  const context = vm.createContext({
    URL, URLSearchParams, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, Date,
    console: { warn() {} }, crypto: webcrypto,
    btoa: v => Buffer.from(v, 'binary').toString('base64'),
    atob: v => Buffer.from(v, 'base64').toString('binary'),
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    }
  })
  const localRequire = id => {
    if (id === 'vue') return { reactive: v => v }
    if (id === '@capacitor/core') return { Capacitor: { isNativePlatform: () => options.native !== false } }
    if (id === './native/plugins') return {
      External: {
        open: async value => { openCalls++; opened.push(value.url) },
        openAuth: async value => {
          openAuthCalls++
          const state = new URL(value.url).searchParams.get('state')
          const callback = `CERUMUSIC://LOGIN/callback/?code=B&state=${state}`
          if (options.onOpenAuth) return options.onOpenAuth({ value, state, callback, setPersisted: v => { persisted = v } })
          persisted = callback
          return { url: callback }
        },
        consumeAuthCallback: async () => {
          consumeCalls++
          const url = persisted
          persisted = null
          return url ? { url } : {}
        },
        clearAuthCallback: async () => { clearCalls++; persisted = null }
      }
    }
    if (id === './net') return {
      errorMessage: (_, fallback) => fallback,
      httpRequest: request => {
        if (request.method !== 'POST') {
          const token = String(request.headers?.Authorization || '').replace(/^Bearer\s+/i, '')
          const sub = token.replace(/^synthetic-/, '') || 'A'
          return Promise.resolve({ status: 200, data: { sub, preferred_username: 'user-' + sub } })
        }
        const params = Object.fromEntries(new URLSearchParams(request.body))
        requests.push(params)
        const pending = JSON.parse(storage.get('ceru.auth.pending.oidc.v2') || 'null')
        const sub = params.code === 'B' ? 'B' : 'B'
        return Promise.resolve({ status: 200, data: tokens(sub, pending?.nonce) })
      }
    }
    throw new Error('Unexpected import: ' + id)
  }
  vm.runInContext('(function(exports, require){' + code + '\n})', context, { filename: path.join(root, 'src/core/auth.ts') })(exports, localRequire)
  return {
    auth: exports, storage, requests, opened,
    stats: () => ({ openAuthCalls, openCalls, consumeCalls, clearCalls }),
    persisted: () => persisted
  }
}

async function check(name, test) {
  try {
    const observed = await test()
    checks.push({ name, pass: true, observed })
    console.log(JSON.stringify(checks.at(-1)))
  } catch (error) {
    checks.push({ name, pass: false, error: error.message })
    console.log(JSON.stringify(checks.at(-1)))
  }
}

await check('callback URL normalization tolerates uppercase scheme/host and trailing slash', async () => {
  const env = environment()
  const norm = env.auth.normalizeAuthCallbackUrl
  assert.equal(norm('CERUMUSIC://LOGIN/callback/?code=B&state=s1'), 'cerumusic://login/callback?code=B&state=s1')
  assert.equal(norm('CeruMusic://Login/callback#code=B&state=s2'), 'cerumusic://login/callback#code=B&state=s2')
  assert.equal(norm('cerumusic://login/callback'), 'cerumusic://login/callback')
  assert.equal(norm('cerumusic://logout/callback?code=B'), null)
  assert.equal(norm('https://login/callback?code=B'), null)
  assert.equal(norm('cerumusic://login/other?code=B'), null)
  assert.equal(norm(''), null)
  assert.equal(env.auth.isAuthCallbackUrl('CERUMUSIC://Login/callback/?code=B'), true)
  return { normalized: 'cerumusic://login/callback', rejectedForeignCallbacks: true }
})

await check('authorize URL keeps resource before ui_locales so tail rewrites cannot corrupt it', async () => {
  const env = environment()
  const url = new URL(env.auth.buildAuthorizeUrl('challenge', 'state', 'nonce'))
  assert.equal(url.searchParams.get('client_id'), 'pwp79ko18ykz9ir6acry7')
  assert.equal(url.searchParams.get('redirect_uri'), 'cerumusic://login/callback')
  assert.equal(url.searchParams.get('resource'), 'https://api.ceru.shiqianjiang.cn/api')
  assert.equal(url.searchParams.get('ui_locales'), 'zh-CN')
  const names = [...url.searchParams.keys()]
  assert.equal(names.at(-1), 'ui_locales')
  assert.ok(names.indexOf('resource') < names.length - 1)
  return { lastParam: names.at(-1), resourceIndex: names.indexOf('resource') }
})

await check('uppercase/trailing-slash callback from system browser exchanges the code once', async () => {
  const env = environment()
  const pending = { verifier: 'synthetic-verifier', state: 'synthetic-state', nonce: 'synthetic-nonce', createdAt: Date.now() }
  env.storage.set('ceru.auth.pending.oidc.v2', JSON.stringify(pending))
  const user = await env.auth.handleAuthCallback('CERUMUSIC://Login/callback/?code=B&state=synthetic-state')
  assert.equal(user?.sub, 'B')
  assert.equal(env.auth.authState.authenticated, true)
  assert.equal(env.requests.length, 1)
  assert.equal(env.requests[0].code_verifier, 'synthetic-verifier')
  assert.equal(env.storage.has('ceru.auth.pending.oidc.v2'), false)
  return { user: 'B', exchanges: 1 }
})

await check('in-app OAuth callback with rewritten casing completes login', async () => {
  const env = environment()
  await env.auth.login()
  assert.equal(env.auth.authState.authenticated, true)
  assert.equal(env.auth.authState.user?.sub, 'B')
  assert.equal(env.requests.length, 1)
  assert.equal(env.stats().openAuthCalls, 1)
  return { user: 'B', exchanges: 1 }
})

await check('lost in-app OAuth result is recovered from the natively persisted callback', async () => {
  const env = environment({
    onOpenAuth: ({ callback, setPersisted }) => {
      setPersisted(callback) // OAuthActivity saved the code, but the Activity result was lost
      return { cancelled: true }
    }
  })
  await env.auth.login()
  assert.equal(env.auth.authState.authenticated, true)
  assert.equal(env.auth.authState.user?.sub, 'B')
  assert.equal(env.requests.length, 1)
  assert.equal(env.stats().consumeCalls, 1)
  assert.equal(env.persisted(), null)
  return { user: 'B', exchanges: 1, recovered: true }
})

await check('startup recovery consumes a persisted callback from a recreated WebView', async () => {
  const env = environment({
    persisted: 'CERUMUSIC://LOGIN/callback/?code=B&state=synthetic-state'
  })
  env.storage.set('ceru.auth.pending.oidc.v2', JSON.stringify({
    verifier: 'synthetic-verifier', state: 'synthetic-state', nonce: 'synthetic-nonce', createdAt: Date.now()
  }))
  const user = await env.auth.consumeNativeAuthCallback()
  assert.equal(user?.sub, 'B')
  assert.equal(env.auth.authState.authenticated, true)
  assert.equal(env.requests.length, 1)
  assert.equal(env.persisted(), null)
  return { user: 'B', exchanges: 1 }
})

await check('double-tapping login opens only one OAuth page and keeps the original pending state', async () => {
  const gate = deferred()
  const env = environment({
    onOpenAuth: ({ callback, setPersisted }) => {
      setPersisted(callback)
      return gate.promise
    }
  })
  const first = env.auth.login()
  const second = env.auth.login()
  for (let attempt = 0; attempt < 100 && env.stats().openAuthCalls === 0; attempt++) {
    await new Promise(resolve => setImmediate(resolve))
  }
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(env.stats().openAuthCalls, 1)
  const pending = JSON.parse(env.storage.get('ceru.auth.pending.oidc.v2'))
  gate.resolve({ url: `CERUMUSIC://Login/callback/?code=B&state=${pending.state}` })
  await Promise.all([first, second])
  assert.equal(env.auth.authState.authenticated, true)
  assert.equal(env.stats().openAuthCalls, 1)
  assert.equal(env.requests.length, 1)
  return { openAuthCalls: 1, exchanges: 1 }
})

await check('native auth recovery wiring is present in App and Android sources', async () => {
  const app = fs.readFileSync(path.join(root, 'src/App.vue'), 'utf8')
  const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8')
  const oauth = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/ceru/music/mobile/OAuthActivity.java'), 'utf8')
  const external = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/ceru/music/mobile/ExternalPlugin.java'), 'utf8')
  assert.match(app, /isAuthCallbackUrl\(url\)/)
  assert.match(app, /consumeNativeAuthCallback\(\)/)
  assert.doesNotMatch(app, /startsWith\('cerumusic:\/\/login'\)/)
  assert.match(manifest, /android:host="login" android:pathPrefix="\/callback"/)
  assert.match(oauth, /saveAuthCallback\(/)
  assert.match(oauth, /onReceivedError\(WebView view, WebResourceRequest request/)
  assert.match(oauth, /"\/callback\/"\.equals\(path\)/)
  assert.match(external, /public void consumeAuthCallback\(PluginCall call\)/)
  assert.match(external, /public void clearAuthCallback\(PluginCall call\)/)
  return { appWiring: true, manifestPathPrefix: true, nativePersistence: true, webViewErrorFallback: true }
})

const exitCode = checks.some(item => !item.pass) ? 1 : 0
const result = {
  command: 'node scripts/test-issue29-auth-callback.mjs',
  sourceRoot: root,
  exitCode,
  scope: 'Actual auth.ts transpiled/executed with synthetic OAuth callbacks and native stubs; no network or real accounts',
  checks
}
if (process.env.CERU_QA_OUT) {
  fs.mkdirSync(process.env.CERU_QA_OUT, { recursive: true })
  fs.writeFileSync(path.join(process.env.CERU_QA_OUT, 'issue29-auth-callback-tests.json'), JSON.stringify(result, null, 2))
}
process.exitCode = exitCode
