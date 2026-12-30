import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const url = process.env.ORBIT_URL || 'http://localhost:3000/'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const p = await browser.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const btn = (name) => p.getByRole('button', { name, exact: true })
async function layout() {
  return p.evaluate(() =>
    Array.from(document.querySelectorAll('main *,header *,footer *,dialog *'))
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.width > 0 && r.right > innerWidth + 2 && !el.closest('.planet') && !el.closest('select')
        )
      })
      .map((el) => el.tagName + '.' + el.className),
  )
}
try {
  await p.goto(url)
  await p.locator('.hero img').evaluate((el) => el.decode())
  await p.evaluate(() => document.fonts.ready)
  for (const width of [320, 375, 390, 430, 580, 635, 740, 768, 840, 1024, 1280, 1440, 1800]) {
    await p.setViewportSize({ width, height: 900 })
    assert.deepEqual(await layout(), [], `overflow at ${width}`)
  }
  const apk = p.locator('.hero a[download]')
  assert.equal(await apk.getAttribute('href'), '/Orbit-PMM-v5.apk')
  assert.equal(
    await p.locator('footer a[download]').getAttribute('href'),
    await apk.getAttribute('href'),
  )
  const [download] = await Promise.all([p.waitForEvent('download'), apk.click()])
  assert.equal(await download.failure(), null)
  assert.equal(download.suggestedFilename(), 'Orbit-PMM-v5.apk')
  await btn('20 XLM No').click()
  assert.match(await p.locator('.replayHead').innerText(), /37.5497/)
  await btn('+40 XLM Yes').click()
  assert.match(await p.locator('.replayHead').innerText(), /37.7466/)
  await btn('+100 XLM No').click()
  await btn('Compare pools').click()
  assert.match(await p.locator('dialog').innerText(), /35.5644/)
  await btn('Close').click()
  await btn('Market alerts').click()
  await btn('Save alert').click()
  await btn('Remove alert').click()
  await btn('Close').click()
  await btn('Explore markets').click()
  await btn('How it works').first().click()
  for (let n = 0; n < 6; n++) await btn('Next trade step').click()
  assert.match(await p.locator('.guidedSteps').innerText(), /3 test XLM/)
  await btn('Got it').click()
  await p.locator('.marketCard .save').first().click()
  await btn('Saved').click()
  assert.equal(await p.locator('.marketCard').count(), 1)
  await btn('All markets').click()
  await p.getByLabel('Search markets').fill('Solana')
  assert.ok((await p.locator('.marketCard').count()) >= 1)
  assert.ok((await p.locator('.marketCard h3').allInnerTexts()).every((t) => t.includes('Solana')))
  await p.getByLabel('Search markets').fill('')
  await btn('Filter and sort').click()
  await p.locator('dialog select').first().selectOption('Pilot')
  await p.locator('dialog .primary').click()
  assert.equal(await p.locator('.marketCard').count(), 5)
  await btn('Rounds').click()
  await btn('5 min').click()
  await btn('15 min').click()
  await btn('1 hour').click()
  await btn('1 day').click()
  await btn('All markets').click()
  await btn('Entertainment').click()
  assert.ok((await p.locator('.marketCard').count()) >= 3)
  await btn('Trending').click()
  await btn('All markets').click()
  await p.locator('.marketCard .no').first().click()
  await p.locator('.tradeHead').waitFor()
  assert.equal(await p.locator('.ticket .no').getAttribute('aria-pressed'), 'true')
  await p.locator('.growth summary').click()
  const projection = p.locator('.growth .stat strong').last()
  const initial = await projection.innerText()
  await p.locator('.growth input').fill('100')
  assert.notEqual(await projection.innerText(), initial)
  await btn('Share').click()
  assert.equal(await p.locator('dialog .ghost').count(), 2)
  await btn('Close').click()
  for (const width of [320, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 900 })
    assert.deepEqual(await layout(), [], `trade overflow at ${width}`)
  }
  await p.locator('.receiptLink').first().click()
  await p.locator('.trail a').first().waitFor()
  await btn('Close').click()
  await p.goto(
    new URL('#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6', url).href,
  )
  await p.locator('.trail a').first().waitFor()
  assert.match(await p.locator('dialog').innerText(), /0.1969022/)
  await btn('Close').click()
  await p.locator('nav a[href="#portfolio"]').click()
  await p.locator('.empty .primary').click()
  assert.equal(await p.locator('.walletOption').count(), 3)
  await btn('Close').click()
  await p.locator('footer a[href="#activity"]').click()
  await btn('Trades').click()
  await p.locator('.event').first().waitFor()
  await p.locator('nav a[href="#traders"]').click()
  await p.locator('.followBtn').first().click()
  await p.locator('.identityLink').first().click()
  await p.locator('.peopleSummary').first().waitFor()
  await p.goto(new URL('#market/3/8', url).href)
  await p.getByText('Resolution rules', { exact: true }).first().waitFor()
  assert.match(await p.locator('.info').innerText(), /6508349/)
  await p.locator('header .brand').click()
  await p.locator('.hero').waitFor()
  await p.locator('footer a[href="#v4"]').click()
  await p.locator('.labPayout').waitFor()
  assert.match(await p.locator('.labPayout').innerText(), /35.6479 XLM/)
  for (const width of [320, 390, 768, 1280]) {
    await p.setViewportSize({ width, height: 900 })
    assert.deepEqual(await layout(), [], 'Simulator overflow at ' + width)
  }
  await p.getByLabel('Vault floor').press('End')
  await p.getByText('No bid', { exact: true }).waitFor()
  await p.getByLabel('Time to close').press('Home')
  await p.getByText('Trading locked', { exact: true }).waitFor()
  await btn('Reset').click()
  await btn('Buy No').click()
  await p.getByLabel('First trade').press('End')
  assert.doesNotMatch(await p.locator('.labPayout').innerText(), /35.6479 XLM/)
  assert.deepEqual(errors, [])
  console.log(
    'Responsive layouts, bookmark, filters, search, payout slider, outcome links, sharing, receipt, wallets, portfolio and activity passed.',
  )
} finally {
  await browser.close()
}
