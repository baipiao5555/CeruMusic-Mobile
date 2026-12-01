import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '..')
const out = path.resolve(root, '../evidence')
const base = 'http://127.0.0.1:5404'
const fixture = path.resolve(out, 'file-import-fixtures/ceru-playlist.cmpl')
const log = fs.createWriteStream(out + '/ceru-playlist-ui-vite.log')
const server = spawn(process.execPath, [root + '/node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5404', '--strictPort'], { cwd: root, windowsHide: true })
server.stdout.pipe(log)
server.stderr.pipe(log)

let browser
try {
  assert.equal(fs.existsSync(fixture), true, 'run test-playlist-file.mjs first')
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
    localStorage.setItem('ceru.settings.v1', JSON.stringify({ pluginAutoUpdate: false, cloudLyrics: false }))
  })
  await page.goto(base + '/#/library')
  await page.waitForFunction(() => window.__ceruDebug && !window.__ceruDebug.pluginState.loading)
  await page.locator('.playlist-actions').getByRole('button', { name: '导入歌单' }).click()
  await page.getByRole('button', { name: '本地文件', exact: true }).click()
  await page.getByLabel('选择歌单文件').setInputFiles(fixture)
  await page.locator('.file-format').waitFor()
  assert.match(await page.locator('.sh-sub').innerText(), /澜音 \.cpl \/ \.cmpl/)
  assert.match(await page.locator('.file-format').innerText(), /澜音歌单 · AES · gzip/)
  assert.match(await page.locator('.file-counts').innerText(), /2 首有效.*1 条重复.*2 首待匹配/)
  assert.equal(await page.locator('.imp-error').count(), 0)
  await page.getByRole('button', { name: '确认导入', exact: true }).click()
  await page.getByText('导入完成', { exact: true }).waitFor()
  assert.match(await page.locator('.file-report').innerText(), /已提交 1 个歌单、2 首/)
  await page.screenshot({ path: out + '/澜音歌单-本地导入.png' })
  assert.deepEqual(errors, [])
  fs.writeFileSync(out + '/ceru-playlist-ui-verification.json', JSON.stringify({ result: 'PASS', fixture, errors }, null, 2))
  console.log('PASS LanYin .cmpl local-file preview and import in the real playlist sheet')
} finally {
  await browser?.close()
  server.kill()
  log.end()
}
