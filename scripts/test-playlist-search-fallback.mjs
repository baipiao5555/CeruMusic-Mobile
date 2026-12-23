import assert from 'node:assert/strict'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '..')
const base = 'http://127.0.0.1:5394'
const server = spawn(process.execPath, [root + '/node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5394', '--strictPort'], { cwd: root, windowsHide: true })
const plugin = String.raw`
exports.manifest={manifestVersion:3,id:'qa.v3.playlist.fallback',name:'歌单回退回归',version:'1.0.0',engines:{hostApi:'^3.0.0',logicRuntime:'ceru-js@1'},entry:{logic:{module:'logic.main'}},provides:{providers:[{id:'qx',name:'QQ音乐',protocols:['music.search@1','music.playlists@1'],qualities:['128k'],connectionMode:'none'}]},uses:{permissions:[]},dataSchemas:{config:1,state:1}}
const item=(id,title)=>({ref:{pluginId:'qa.v3.playlist.fallback',providerId:'qx',kind:'playlist',id},title,capabilities:[],playlist:{trackCount:50,author:'QA'}})
exports.activate=function(ctx){ctx.providers.register('qx',{playlists:{search:async()=>({items:[]}),get:async()=>({items:[]})},tracks:{search:async(request)=>request.cursor==='1'?{items:[item('p2','大奉打更人 第二页')]}:request.kinds?.includes('playlist')?{items:[item('p1','大奉打更人 电视剧原声')],nextCursor:'1'}:{items:[]}}})}
`

let browser
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(base)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  await context.route('**/*', route => {
    const host = new URL(route.request().url()).hostname
    return ['127.0.0.1', 'localhost'].includes(host) ? route.continue() : route.abort('blockedbyclient')
  })
  await context.addInitScript(() => { try { localStorage.setItem('ceru.update.v1', JSON.stringify({ autoCheck: false })) } catch {} })
  const page = await context.newPage()
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__ceruDebug && !window.__ceruDebug.pluginState.loading)
  await page.evaluate(async source => {
    const d = window.__ceruDebug
    for (const plugin of [...d.pluginState.plugins]) { try { await d.removePlugin(plugin.pluginId) } catch {} }
    const p = await d.installPlugin(source, { enable: true, grantDeclared: true })
    d.selectProvider('qx', p.pluginId)
  }, plugin)
  await page.evaluate(() => { location.hash = '#/search' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '歌单/专辑' }).click()
  const input = page.getByRole('searchbox', { name: '歌单或专辑名称' })
  await input.fill('大奉打更人')
  await input.press('Enter')
  const first = page.locator('.playlist-row').filter({ hasText: '大奉打更人 电视剧原声' })
  await first.waitFor({ state: 'visible', timeout: 10000 })
  const more = page.getByRole('button', { name: '加载更多歌单' })
  await more.waitFor({ state: 'visible' })
  await more.click()
  const second = page.locator('.playlist-row').filter({ hasText: '大奉打更人 第二页' })
  await second.waitFor({ state: 'visible', timeout: 10000 })
  assert.ok(await first.isVisible())
  assert.ok(await second.isVisible())
  console.log('PASS playlist search falls back to tracks.search(kinds=playlist) and keeps pagination')
} finally {
  await browser?.close()
  server.kill()
}
