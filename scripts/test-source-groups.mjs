import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.CERU_TEST_URL || 'http://127.0.0.1:5180'
const executablePath =
  process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const plugin = String.raw`
exports.manifest = {
  manifestVersion: 2,
  id: 'qa.source.groups',
  name: 'UI Source Fixture',
  version: '1.0.0',
  engines: { hostApi: '^2.0.0', logicRuntime: 'ceru-js@1' },
  modules: { logic: { entry: 'logic.main' } },
  contributes: {
    providers: [
      { id: 'qq', name: 'QQ音乐', protocols: ['https'], qualities: ['128k'] },
      { id: 'kg', name: '酷狗音乐', protocols: ['https'], qualities: ['128k'] }
    ]
  }
}
exports.activate = function () {}
`

const browser = await chromium.launch({ executablePath, headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
await context.route('**/*', (route) => {
  const hostname = new URL(route.request().url()).hostname
  return ['127.0.0.1', 'localhost'].includes(hostname)
    ? route.continue()
    : route.abort('blockedbyclient')
})
await context.addInitScript(() => {
  try {
    localStorage.setItem('ceru.update.v1', JSON.stringify({ autoCheck: false }))
  } catch {}
})
const page = await context.newPage()

try {
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__ceruDebug && !window.__ceruDebug.pluginState.loading)
  await page.evaluate((source) =>
    window.__ceruDebug.installPlugin(source, { enable: true, grantDeclared: true }), plugin)
  await page.evaluate(() => { location.hash = '#/plugins?tab=installed' })
  await page.waitForFunction(() => location.hash.includes('tab=installed'))
  const platforms = page.getByRole('tab', { name: '使用来源' })
  if (await platforms.count()) await platforms.click()
  const qq = page.locator('.b-platform-row[data-platform="qq"]')
  const kugou = page.locator('.b-platform-row[data-platform="kugou"]')
  await qq.waitFor({ state: 'visible' })
  await kugou.waitFor({ state: 'visible' })
  assert.match(await qq.innerText(), /QQ音乐/)
  assert.match(await kugou.innerText(), /酷狗音乐/)
  await qq.locator('.b-platform-summary').click()
  const qqSource = page.locator('.b-source-item[data-provider="qq"]').filter({ hasText: 'UI Source Fixture' })
  await qqSource.waitFor({ state: 'visible' })
  assert.match(await qqSource.innerText(), /UI Source Fixture/)
  console.log('PASS source groups: installed providers appear as platform rows and open their source dialog')
} finally {
  await browser.close()
}
