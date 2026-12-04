import assert from 'node:assert/strict'
import { build } from 'esbuild'

const calls = []
let afterRegister
globalThis.nativeAudioQA = {
  start: async () => ({ port: 54321, token: 'qa-token' }),
  registerStream: async input => { calls.push(['register', input]); afterRegister?.(); return { id: 'qa-stream' } },
  releaseStream: async input => { calls.push(['release', input]) }
}
const fixtures = new Map([
  ['@capacitor/core', 'export const Capacitor={isNativePlatform:()=>true}; export const registerPlugin=()=>globalThis.nativeAudioQA'],
  ['../plugin/manager', `export const allProviders=()=>[{pluginId:'qa',providerId:'qa',qualities:['128k']}];
    export const invokeProvider=async()=>({ok:true,url:'https://mf.audio.test/a?q=%2B',requestHeaders:{Referer:'https://mf.audio.test/',Authorization:'test'}})`],
  ['../sync/webdavMedia', 'export const isWebDavTrack=()=>false; export const resolveWebDavTrackSource=()=>{}']
])
const result = await build({
  entryPoints: ['src/core/playback/source.ts'], bundle: true, format: 'esm', platform: 'node', write: false,
  plugins: [{ name: 'native-audio-double', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => {
      if (path === './plugin/manager') path = '../plugin/manager'
      if (fixtures.has(path)) return { path, namespace: 'qa' }
    })
    builder.onLoad({ filter: /.*/, namespace: 'qa' }, ({ path }) => ({ contents: fixtures.get(path) }))
  } }]
})
const { playableSource } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'))
const track = { id:'qa', pluginId:'qa', providerId:'qa', ref:{id:'qa',kind:'track',providerId:'qa'}, qualities:['128k'] }
const source = await playableSource(track, '128k')
assert.equal(source.url, 'http://127.0.0.1:54321/stream?t=qa-token&s=qa-stream')
assert.deepEqual(calls, [['register', { url:'https://mf.audio.test/a?q=%2B', headers:{ Referer:'https://mf.audio.test/', Authorization:'test' } }]])
source.release()
assert.deepEqual(calls.at(-1), ['release', { id:'qa-stream' }])

const controller = new AbortController()
afterRegister = () => controller.abort()
await assert.rejects(playableSource(track, '128k', controller.signal), { name:'AbortError' })
assert.deepEqual(calls.slice(2).map(([op]) => op), ['register', 'release'])
console.log('PASS Android playback URL uses native registration (no Blob), never embeds headers, and releases stale registrations on abort')
