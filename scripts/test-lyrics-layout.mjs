import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '..')
const out = path.resolve(root, '../evidence')
const base = 'http://127.0.0.1:5403'
const log = fs.createWriteStream(out + '/lyrics-layout-vite.log')
const server = spawn(process.execPath, [root + '/node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5403', '--strictPort'], { cwd: root, windowsHide: true })
server.stdout.pipe(log)
server.stderr.pipe(log)

const lyrics = [
  { startTimeMs: 15000, endTimeMs: 19000, text: 'Shawty got that crazy love', translation: '美女 你赢得了我炽热的心' },
  { startTimeMs: 19000, endTimeMs: 24000, text: 'Like put me inside an insane asylum love', translation: '让我爱你成疾' },
  { startTimeMs: 24000, endTimeMs: 28000, text: 'And lock me up', translation: '我的心牢牢被你抓住' },
  { startTimeMs: 28000, endTimeMs: 33000, text: 'She got that killa touch', translation: '她有着致命诱惑' },
  { startTimeMs: 33000, endTimeMs: 38000, text: 'Can\'t get enough', translation: '无法满足' }
]
const track = {
  id: 'qa-lyrics', providerId: 'qa', pluginId: 'qa', providerName: 'QA', title: 'Fatal Love', artist: 'Jori King',
  album: '', durationMs: 190000, artwork: '', qualities: ['128k'],
  ref: { id: 'qa-lyrics', providerId: 'qa', kind: 'track', scope: 'provider' }
}

let browser
try {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(base)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    if (window.top !== window) return
    localStorage.setItem('ceru.update.v1', JSON.stringify({ autoCheck: false }))
    localStorage.setItem('ceru.settings.v1', JSON.stringify({
      pluginAutoUpdate: false, cloudLyrics: false, showLyricTranslation: true, lyricScale: 1
    }))
  })
  await page.goto(base + '/#/player')
  await page.waitForFunction(() => window.__ceruDebug && !window.__ceruDebug.pluginState.loading)
  await page.evaluate(({ track, lyrics }) => {
    const state = window.__ceruDebug.player.playerState
    state.queue = [track]
    state.index = 0
    state.currentTime = 0
    state.duration = 190
    state.lyrics = lyrics
    state.activeLyric = -1
    state.lyricsLoading = false
    state.lyricSource = 'QA'
    state.playing = false
    state.loading = false
  }, { track, lyrics })
  await page.evaluate(() => { location.hash = '#/player' })
  await page.locator('.player .p-title').filter({ hasText: 'Fatal Love' }).waitFor()
  await page.waitForTimeout(250)
  await page.screenshot({ path: out + '/歌曲页-浅色背景.png' })
  const playerTheme = await page.locator('.player').evaluate(player => {
    const title = player.querySelector('.p-title')
    const veil = player.querySelector('.p-veil')
    return { background: getComputedStyle(player).backgroundColor, title: getComputedStyle(title).color, veil: getComputedStyle(veil).backgroundImage }
  })
  assert.equal(playerTheme.background, 'rgb(216, 215, 209)')
  assert.equal(playerTheme.title, 'rgb(20, 55, 78)')
  await page.locator('.p-tabs').getByRole('button', { name: '歌词', exact: true }).click()
  await page.locator('.ly').waitFor()
  await page.waitForTimeout(260)
  assert.equal(await page.locator('.ly-line.cur').count(), 1)
  assert.match(await page.locator('.ly-line.cur').innerText(), /Shawty got that crazy love/)
  assert.equal(await page.locator('.ly-tabs').count(), 0)
  assert.equal(await page.getByRole('button', { name: /隐藏翻译/ }).count(), 1)
  assert.match(await page.locator('.ly-now').innerText(), /Fatal Love/)
  assert.match(await page.locator('.ly-now').innerText(), /Jori King/)

  const geometry = await page.locator('.ly-box').evaluate(box => {
    const active = box.querySelector('.ly-line.cur')
    const b = box.getBoundingClientRect()
    const a = active.getBoundingClientRect()
    const style = getComputedStyle(active)
    return {
      centerDelta: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)),
      opacity: Number(style.opacity),
      filter: style.filter,
      lineCount: box.querySelectorAll('.ly-line').length,
      visibleContext: [...box.querySelectorAll('.ly-line:not(.cur)')].filter(el => Number(getComputedStyle(el).opacity) > 0.1).length
    }
  })
  console.log('GEOMETRY', JSON.stringify(geometry))
  assert.ok(geometry.centerDelta < 40, 'before the first timestamp the first line should be centered')
  assert.ok(geometry.opacity > 0.95, 'focused line must not be faded')
  assert.equal(geometry.filter, 'none')
  assert.ok(geometry.visibleContext >= 1, 'context lines must not disappear completely')
  const lyricsBackground = await page.locator('.ly').evaluate(element => ({
    background: getComputedStyle(element).backgroundColor,
    veil: getComputedStyle(element.querySelector('.ly-veil')).backgroundImage
  }))
  assert.equal(lyricsBackground.background, playerTheme.background)
  assert.equal(lyricsBackground.veil, playerTheme.veil)
  await page.screenshot({ path: out + '/歌词页-参考样式.png' })

  await page.evaluate(() => { window.__ceruDebug.player.playerState.activeLyric = 2 })
  await page.waitForTimeout(450)
  assert.match(await page.locator('.ly-line.cur').innerText(), /And lock me up/)
  await page.screenshot({ path: out + '/歌词页-当前行.png' })
  assert.deepEqual(errors, [])
  fs.writeFileSync(out + '/lyrics-layout-verification.json', JSON.stringify({
    result: 'PASS', geometry, playerTheme, lyricsBackground, errors, scope: 'Actual Vue Player with synthetic state; not Android device rendering'
  }, null, 2))
  console.log('PASS lyrics page reference layout and pre-first-line focus', JSON.stringify(geometry))
} finally {
  await browser?.close()
  server.kill()
  log.end()
}
