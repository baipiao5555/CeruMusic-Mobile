import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:5464'
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5464', '--strictPort'], { stdio: 'ignore' })
const fixture = `exports.manifest={manifestVersion:2,id:'qa.issues.binary',name:'Binary QA',version:'1.0.0',engines:{hostApi:'^2.0.0',logicRuntime:'ceru-js@1'},modules:{logic:{entry:'logic.main'}},permissions:[{key:'network',name:'network.request',reason:'QA'}],contributes:{providers:[{id:'qa',name:'QA',qualities:['128k'],protocols:['music.search@1']}]}}
exports.activate=core=>{
  const http=core.http.create({permissionKey:'network'})
  core.providers.register('qa',{tracks:{search:async(q,operation)=>{
    const r=await http.request('https://binary.test/'+q.query,{operation,...(q.query==='binary'?{responseType:'arraybuffer',headers:{Range:'bytes=0-5'}}:{})})
    const title=r.data instanceof Uint8Array ? Array.from(r.data).join(',') : typeof r.data+':'+(r.data?.test||'')
    return {items:[{ref:{providerId:'qa',kind:'track',id:'1',scope:'provider'},title,metadata:{artists:['QA'],qualities:['128k']},capabilities:['play']}]}
  }}})
}`

let browser
try {
  for (let i = 0; i < 80; i++) {
    if (await fetch(base).then(r => r.ok, () => false)) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.addInitScript(() => localStorage.setItem('ceru.update.v1', JSON.stringify({ autoCheck: false })))
  let range
  await page.route('https://binary.test/**', route => {
    if (route.request().url().endsWith('/binary')) {
      range = route.request().headers().range
      return route.fulfill({ status: 206, contentType: 'application/octet-stream', body: Buffer.from([255, 251, 144, 100, 0, 128]) })
    }
    return route.fulfill({ json: { test: 'unchanged' } })
  })
  await page.goto(base + '/#/player')
  await page.waitForFunction(() => window.__ceruDebug && !window.__ceruDebug.pluginState.loading)
  const received = await page.evaluate(async code => {
    const d = window.__ceruDebug
    const installed = await d.installPlugin(code, { enable: true, grantDeclared: true })
    const provider = d.allProviders(true).find(p => p.pluginId === installed.pluginId)
    const search = query => d.invokeProvider(provider, 'tracks.search', [{ query, kinds: ['track'], limit: 5 }])
    const binary = (await search('binary')).items[0]
    const text = (await search('text')).items[0]
    Object.assign(d.player.playerState, {
      queue: [d.player.toTrack(text, provider)], index: 0, activeLyric: 0,
      lyrics: [{ time: 0, startTimeMs: 0, text: '当前歌词' }, { time: 10000, startTimeMs: 10000, text: '下一句' }]
    })
    return [binary.title, text.title]
  }, fixture)
  await page.evaluate(() => { location.hash = '#/player' })
  console.log('binary:', received, 'range:', range)
  await page.locator('.p-tabs').getByRole('button', { name: '歌词', exact: true }).click()
  const next = page.locator('.ly-line').filter({ hasText: '下一句' })
  await next.waitFor()
  const style = () => next.evaluate(el => ({ filter: getComputedStyle(el).filter, opacity: Number(getComputedStyle(el).opacity) }))
  const initial = await style()
  console.log('binary/default:', JSON.stringify({ received, range, initial }))
  assert.equal(range, 'bytes=0-5')
  assert.equal(received[1], 'object:unchanged')
  assert.match(initial.filter, /^blur\(/)
  if (!process.argv.includes('--observe')) {
    assert.equal(received[0], '255,251,144,100,0,128')
    await page.getByRole('button', { name: '播放设置与定时' }).click()
    const setting = page.getByRole('switch', { name: '模糊非当前歌词' })
    assert.equal(await setting.getAttribute('aria-checked'), 'true')
    await setting.click()
    await page.waitForFunction(() => getComputedStyle(document.querySelectorAll('.ly-line')[1]).filter === 'none')
    await page.waitForFunction(opacity => Number(getComputedStyle(document.querySelectorAll('.ly-line')[1]).opacity) > opacity, initial.opacity)
    await page.reload()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('ceru.settings.v1')).blurInactiveLyrics === false)
    console.log('PASS SDK sandbox returns exact bytes without changing JSON; lyric switch disables blur, improves contrast and persists')
  }
} finally {
  await browser?.close()
  server.kill()
}
