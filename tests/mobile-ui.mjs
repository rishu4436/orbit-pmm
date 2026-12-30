// Exercise the Android layout with a simulated Capacitor bridge. No funds or public writes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(15000)
  await p.route('https://**/*', (r) => r.abort())
  const bridge = readFileSync(
    'node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js',
    'utf8',
  )
  await p.addInitScript((source) => {
    window.androidBridge = {
      postMessage(raw) {
        const { callbackId, pluginId, methodName, options } = JSON.parse(raw)
        window.invocations.push([pluginId, methodName, options])
        if (methodName === 'addListener') return
        const data =
          pluginId === 'CapacitorHttp'
            ? { status: 200, data: { events: [], cursor: 0, more: false } }
            : methodName === 'checkPermissions'
              ? { display: 'granted' }
              : {}
        const result =
          methodName === 'wallet'
            ? { success: false, error: { message: 'Biometric check cancelled.' } }
            : { success: true, data }
        queueMicrotask(() =>
          window.androidBridge.onmessage({
            data: JSON.stringify({ callbackId, pluginId, methodName, ...result }),
          }),
        )
      },
    }
    window.WEBVIEW_SERVER_URL = location.origin
    ;(0, eval)(source)
    window.invocations = []
    const groups = {
      App: ['getLaunchUrl', 'addListener'],
      OrbitDevice: ['ready', 'watch', 'shareCard', 'wallet'],
      CapacitorHttp: ['request'],
      Share: ['share'],
      LocalNotifications: ['addListener', 'checkPermissions', 'requestPermissions', 'schedule'],
    }
    window.Capacitor.PluginHeaders = Object.entries(groups).map(([name, methods]) => ({
      name,
      methods: methods.map((name) => ({
        name,
        rtype: name === 'addListener' ? 'callback' : 'promise',
      })),
    }))
  }, bridge)
  await p.goto(process.env.ORBIT_URL || 'http://localhost:3000/', { waitUntil: 'domcontentloaded' })
  await p.locator('.orbitApp nav svg').first().waitFor()
  await p.evaluate(() => document.fonts.ready)
  const btn = (text) => p.getByRole('button', { name: text, exact: true })
  for (const width of [320, 360, 412, 768, 390]) {
    await p.setViewportSize({ width, height: 844 })
    const nav = await p.locator('nav').boundingBox()
    assert.ok(nav.y > 730 && nav.y + nav.height <= 845)
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'horizontal overflow at ' + width,
    )
  }
  if (process.env.SCREEN_DIR) await p.screenshot({ path: process.env.SCREEN_DIR + '/home.png' })
  await btn('Connect wallet').click()
  assert.equal(await p.locator('.walletOption').count(), 2)
  await p.getByText('Device wallet', { exact: false }).first().click()
  await p.getByText('Biometric check cancelled.').waitFor()
  await btn('Close').click()
  await btn('Market alerts').click()
  await p.getByText('Device notifications').click()
  await p.waitForFunction(() => window.invocations.some((c) => c[1] === 'watch' && c[2].enabled))
  await btn('Close').click()
  await p.locator('nav a[href="#feed"]').click()
  await p.locator('.prediction').first().waitFor()
  if (process.env.SCREEN_DIR) await p.screenshot({ path: process.env.SCREEN_DIR + '/feed.png' })
  await btn('Share prediction').first().click()
  await btn('Share card').click()
  await p.waitForFunction(() =>
    window.invocations.some(
      (c) =>
        c[1] === 'shareCard' &&
        c[2].png.startsWith('iVBOR') &&
        c[2].text.includes('https://orbitpmm.vercel.app/#feed/post/'),
    ),
  )
  await btn('Close').click()
  await p.locator('nav a[href="#markets"]').click()
  await p.locator('.marketCard').first().waitFor()
  await p.context().setOffline(true)
  await p.getByText('Offline · Saved market history', { exact: false }).first().waitFor()
  assert.ok((await p.locator('.marketCard').count()) > 0)
  assert.deepEqual(errors, [])
  console.log(
    'Android layout, wallet cancellation, alerts, sharing, navigation and offline market display passed.',
  )
} finally {
  await browser.close()
}
