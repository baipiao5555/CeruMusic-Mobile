import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const root = path.resolve(process.env.CERU_SOURCE_ROOT || path.join(import.meta.dirname, '..'))
const require = createRequire(path.join(process.env.CERU_DEPENDENCY_ROOT || root, 'package.json'))
const ts = require('typescript')
const checks = []
async function check(name, fn) {
  try {
    const observed = await fn()
    checks.push({ name, pass: true, observed })
    console.log(JSON.stringify(checks.at(-1)))
  } catch (error) {
    checks.push({ name, pass: false, error: error.message })
    console.log(JSON.stringify(checks.at(-1)))
  }
}

function loadBackgroundAudio(native = true) {
  const source = fs.readFileSync(path.join(root, 'src/core/native/backgroundAudio.ts'), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
  }).outputText
  const calls = { syncLibrary: [], lyrics: [] }
  const exports = {}
  const plugin = {
    syncLibrary: async options => { calls.syncLibrary.push(options) },
    lyrics: async options => { calls.lyrics.push(options) },
    update: async () => undefined,
    start: async () => undefined,
    progress: async () => undefined,
    seek: async () => undefined,
    diagnostics: async () => ({ entries: [] }),
    stop: async () => undefined,
    addListener: async () => ({ remove: async () => undefined })
  }
  const context = vm.createContext({
    console, setTimeout, clearTimeout, URL, URLSearchParams,
    Promise, JSON, Math, Number, String, Array, Object
  })
  const localRequire = id => {
    if (id === '@capacitor/core') return {
      Capacitor: { isNativePlatform: () => native },
      registerPlugin: () => plugin
    }
    if (id === '../settings') return { settingsState: { playOnHeadset: true, allowAudioMix: true, islandCompat: false, lyricOffsetMs: 0, systemLyrics: true, systemLyricsTranslation: true } }
    if (id === '../logs') return { logEvent: () => undefined }
    if (id === '../lyrics/timeline') return { toNativeLyricLines: lines => lines }
    throw new Error('Unexpected import: ' + id)
  }
  vm.runInContext('(function(exports, require){' + code + '\n})', context, {
    filename: path.join(root, 'src/core/native/backgroundAudio.ts')
  })(exports, localRequire)
  return { api: exports, calls }
}

const track = (id, title, artist, extra = {}) => ({
  id,
  providerId: 'tx',
  pluginId: 'ceru.qq',
  providerName: 'QQ音乐',
  ref: { providerId: 'tx', kind: 'track', id },
  title,
  artist,
  album: '专辑',
  durationMs: 180000,
  artwork: `https://img.example/${id}.jpg?size={size}`,
  qualities: ['128k'],
  ...extra
})

await check('vivo loop mode mapping matches widget 1=list / 2=single / 3=random', async () => {
  const { api } = loadBackgroundAudio()
  assert.equal(api.vivoLoopModeNumber('order'), 1)
  assert.equal(api.vivoLoopModeNumber('repeat-all'), 1)
  assert.equal(api.vivoLoopModeNumber('repeat-one'), 2)
  assert.equal(api.vivoLoopModeNumber('shuffle'), 3)
  return { list: 1, single: 2, shuffle: 3 }
})

await check('library snapshot carries queue, favorites, current key, mode and heart state', async () => {
  const { api } = loadBackgroundAudio()
  const queue = [track('1', '第一首', '甲'), track('2', '第二首', '乙'), track('3', '第三首', '丙')]
  const favorite = track('2', '第二首', '乙')
  const snapshot = api.buildVivoLibrarySnapshot(
    { queue, index: 1, mode: 'repeat-one' },
    [favorite, track('9', '收藏九', '丁')]
  )
  assert.equal(snapshot.currentKey, 'ceru.qq:tx:2')
  assert.equal(snapshot.currentIndex, 1)
  assert.equal(snapshot.mode, 2)
  assert.equal(snapshot.favorite, true)
  assert.equal(snapshot.queue.length, 3)
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.queue[0])), {
    key: 'ceru.qq:tx:1',
    title: '第一首',
    artist: '甲',
    album: '专辑',
    artwork: 'https://img.example/1.jpg?size={size}',
    durationMs: 180000
  })
  assert.equal(snapshot.favorites.length, 2)
  const missing = api.buildVivoLibrarySnapshot({ queue, index: 0, mode: 'shuffle' }, [favorite])
  assert.equal(missing.favorite, false)
  assert.equal(missing.mode, 3)
  const huge = api.buildVivoLibrarySnapshot({ queue: Array.from({ length: 650 }, (_, i) => track(String(i), 't'.repeat(300), 'a')), index: 0, mode: 'order' }, [])
  assert.equal(huge.queue.length, 500)
  return { currentKey: snapshot.currentKey, favorite: snapshot.favorite, cap: huge.queue.length }
})

await check('vivo mediaId resolves to queue index or favorite track, and ignores the empty sentinel', async () => {
  const { api } = loadBackgroundAudio()
  const queue = [track('1', '第一首', '甲'), track('2', '第二首', '乙')]
  const favorites = [track('3', '收藏三', '丙'), track('4', '收藏四', '丁')]
  const plain = value => value === null ? null : JSON.parse(JSON.stringify(value))
  assert.deepEqual(plain(api.resolveVivoPlayTarget('vivomusicmix_current_list:1', queue, favorites)), { kind: 'queue', index: 1 })
  assert.equal(api.resolveVivoPlayTarget('vivomusicmix_current_list:9', queue, favorites), null)
  const fav = api.resolveVivoPlayTarget('vivomusicmix_favorite_list:1', queue, favorites)
  assert.equal(fav.kind, 'favorite')
  assert.equal(fav.track.id, '4')
  assert.deepEqual(plain(api.resolveVivoPlayTarget('ceru.qq:tx:2', queue, favorites)), { kind: 'queue', index: 1 })
  assert.equal(api.resolveVivoPlayTarget('vivomusicmix:empty', queue, favorites), null)
  assert.equal(api.resolveVivoPlayTarget('vivomusicmix_local_list:0', queue, favorites), null)
  return { queueIndex: 1, favoriteId: '4', sentinelIgnored: true }
})

await check('syncBackgroundLibrary sends native payload and compacts oversized snapshots', async () => {
  const { api, calls } = loadBackgroundAudio(true)
  const queue = [track('1', '第一首', '甲'), track('2', '第二首', '乙')]
  const snapshot = api.buildVivoLibrarySnapshot({ queue, index: 1, mode: 'repeat-all' }, [queue[1]])
  api.syncBackgroundLibrary(snapshot)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.syncLibrary.length, 1)
  const payload = JSON.parse(calls.syncLibrary[0].payload)
  assert.equal(payload.queue.length, 2)
  assert.equal(payload.favorites.length, 1)
  assert.equal(payload.currentKey, 'ceru.qq:tx:2')
  assert.equal(payload.mode, 1)
  assert.equal(payload.favorite, true)

  const big = api.buildVivoLibrarySnapshot({
    queue: Array.from({ length: 500 }, (_, i) => track(String(i), '很长的标题'.repeat(40), '很长的歌手'.repeat(30), { artwork: 'https://example.com/' + 'p'.repeat(1900) })),
    index: 0,
    mode: 'order'
  }, Array.from({ length: 500 }, (_, i) => track('f' + i, '收藏标题'.repeat(40), '歌手', { artwork: 'https://example.com/' + 'q'.repeat(1900) })))
  api.syncBackgroundLibrary(big)
  await new Promise(resolve => setImmediate(resolve))
  const compacted = calls.syncLibrary[1].payload
  assert.ok(compacted.length <= 300000, 'payload should be compacted under 300k chars')
  const compactedJson = JSON.parse(compacted)
  assert.ok(compactedJson.queue.length <= 250)
  return { firstPayloadChars: calls.syncLibrary[0].payload.length, compactedChars: compacted.length, compactedQueue: compactedJson.queue.length }
})

await check('non-native platforms never call the native library bridge', async () => {
  const { api, calls } = loadBackgroundAudio(false)
  api.syncBackgroundLibrary(api.buildVivoLibrarySnapshot({ queue: [track('1', 'a', 'b')], index: 0, mode: 'order' }, []))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.syncLibrary.length, 0)
  return { nativeCalls: 0 }
})

await check('Android browser service exposes the vivo protocol, lists, rating, playback and extras', async () => {
  const service = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/ceru/music/mobile/MediaPlaybackService.java'), 'utf8')
  const island = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/ceru/music/mobile/VivoIslandNotifier.java'), 'utf8')
  const bridge = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/ceru/music/mobile/BackgroundAudioPlugin.java'), 'utf8')
  const plugin = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/ceru/music/mobile/BackgroundAudioPlugin.java'), 'utf8')
  const app = fs.readFileSync(path.join(root, 'src/App.vue'), 'utf8')
  const player = fs.readFileSync(path.join(root, 'src/core/playback/player.ts'), 'utf8')
  const audio = fs.readFileSync(path.join(root, 'src/core/native/backgroundAudio.ts'), 'utf8')

  assert.match(service, /VIVO_SUPPORT_EVENTS = 4095L/)
  assert.match(service, /public static final String ACTION_LIBRARY = "com\.ceru\.music\.mobile\.action\.LIBRARY"/)
  assert.match(service, /public IBinder onBind\(Intent intent\)[\s\S]*?super\.onBind\(intent\)[\s\S]*?VIVO_SERVICE_ACTION[\s\S]*?BROWSER_SERVICE_ACTION/)
  assert.match(service, /private List<MediaBrowser\.MediaItem> buildVivoChildren\(String parentId, Bundle options\)/)
  assert.match(service, /onLoadChildren\(\s*String parentId,[\s\S]*?Bundle options\s*\)/)
  for (const id of ['vivomusicmix_current_list', 'vivomusicmix_favorite_list', 'vivomusicmix_local_list', 'vivomusicmix:empty']) {
    assert.ok(service.includes(id), 'missing ' + id)
  }
  assert.match(service, /VIVO_ROOT_ID/)
  assert.match(service, /VIVO_KEY_HAS_MORE/)
  assert.match(service, /VIVO_KEY_PAGE/)
  assert.match(service, /FLAG_PLAYABLE/)
  assert.match(service, /FLAG_BROWSABLE/)
  assert.match(service, /@Override\s+public void onSetRating\(Rating rating\)/)
  assert.match(service, /Rating\.newHeartRating\(/)
  assert.match(service, /MediaMetadata\.METADATA_KEY_RATING/)
  assert.match(service, /MediaMetadata\.METADATA_KEY_ART_URI/)
  assert.match(service, /MediaMetadata\.METADATA_KEY_ALBUM_ART_URI/)
  assert.match(service, /MediaMetadata\.METADATA_KEY_DISPLAY_ICON_URI/)
  assert.match(service, /replace\("\{size\}", "480"\)/)
  assert.match(service, /onPlayFromMediaId\(String id, Bundle extras\)[\s\S]*?emit\("playFromMediaId:"/)
  assert.match(service, /onSkipToQueueItem\(long id\)[\s\S]*?emit\("skipToQueueItem:"/)
  assert.match(service, /onCustomAction\(String action, Bundle extras\)[\s\S]*?VIVO_ACTION_PLAY_MODE/)
  assert.match(service, /VIVO_LOOP_MODE_KEY/)
  assert.match(service, /ACTION_LIBRARY\.equals\(action\)/)
  assert.match(service, /notifyChildrenChanged\(parent\)/)
  assert.match(service, /VIVO_LYRIC_RESEND_MS = 25_000L/)
  assert.match(service, /private void publishVivoExtras\(boolean force\)/)
  assert.match(service, /vivoExtrasValid[\s\S]*?publishVivoExtras\(true\)/)
  assert.match(service, /PlaybackState\.ACTION_SET_RATING/)
  assert.match(service, /PlaybackState\.ACTION_SKIP_TO_QUEUE_ITEM/)

  const twoParam = island.indexOf('"getSceneStatus", String.class, String.class')
  const threeParam = island.indexOf('"getSceneStatus", String.class, String.class, int.class')
  assert.ok(twoParam > 0 && threeParam > twoParam, '2-param getSceneStatus must be tried before the 3-param fallback')
  assert.match(island, /getSceneStatus\(String,String\) hit/)
  assert.match(island, /getSceneStatus\(String,String,int\) fallback hit/)

  assert.match(bridge, /@PluginMethod\s+public void syncLibrary\(PluginCall call\)/)
  assert.match(plugin, /MediaPlaybackService\.ACTION_LIBRARY/)
  assert.match(app, /buildVivoLibrarySnapshot/)
  assert.match(app, /syncBackgroundLibrary/)
  assert.match(app, /resolveVivoPlayTarget/)
  assert.match(app, /playQueueIndex/)
  assert.match(app, /favorite:true/)
  assert.match(app, /action\.startsWith\('playFromMediaId:'\)/)
  assert.match(app, /action\.startsWith\('skipToQueueItem:'\)/)
  assert.match(app, /setLoopMode:/)
  assert.match(player, /export async function playQueueIndex\(index: number\)/)
  assert.match(audio, /syncLibrary\(options: \{ payload: string \}\)/)

  return {
    supportEvents: 4095,
    onBindVivoAction: true,
    browseTrees: 3,
    onSetRating: true,
    artUriAndRating: true,
    lrcResendMs: 25000,
    getSceneStatus2ArgFirst: true,
    jsBridgeWired: true
  }
})

const failed = checks.filter(item => !item.pass).length
if (process.env.CERU_QA_OUT) {
  fs.mkdirSync(process.env.CERU_QA_OUT, { recursive: true })
  fs.writeFileSync(
    path.join(process.env.CERU_QA_OUT, 'issue3-vivo-player-tests.json'),
    JSON.stringify({ checks, failed, sourceRoot: root }, null, 2)
  )
}
console.log(`issue #3 vivo player checks: ${checks.length - failed}/${checks.length} passed`)
process.exitCode = failed ? 1 : 0
