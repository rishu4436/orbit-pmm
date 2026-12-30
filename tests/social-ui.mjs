import { chromium } from 'playwright'
import { Keypair } from '@stellar/stellar-sdk'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { preview } from 'vite'

// Public archive fixture, while v3 market 1 is open. No wallet funding or network writes.
delete process.env.DATABASE_URL
process.env.ORBIT_SOCIAL_STORE = 'memory://'
const fixed = Date.parse('2026-12-30T12:00:00Z')
const server = await preview({ preview: { port: 0, host: '127.0.0.1', strictPort: true } })
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
const actual = Date.now
const errors = []
let browser
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function trader(width) {
  const key = Keypair.random()
  const p = await browser.newPage({ viewport: { width, height: 900 } })
  p.setDefaultTimeout(9000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', async (r) => {
    if (r.url().startsWith(url + 'api/social') && !r.ok()) console.log(r.status(), await r.text())
  })
  await p.route('https://**/*', (r) => r.abort())
  await p.clock.setFixedTime(new Date(fixed))
  await p.addInitScript(
    (wallet) => sessionStorage.setItem('orbit:testnet:session:v2', JSON.stringify(wallet)),
    { address: key.publicKey(), mode: 'temporary', temporary: key.secret() },
  )
  return p
}
async function noOverflow(p) {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p.url())
}
async function reply(p, text) {
  await p.getByLabel('Your reply').fill(text)
  await btn(p, 'Send reply').click()
  await p.locator('.replyLine').filter({ hasText: text }).waitFor()
}
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  // Align server time with the archived market fixture.
  const a = await trader(1300),
    b = await trader(375)
  const offset = fixed - actual()
  Date.now = () => actual() + offset
  await a.goto(url + '#profile')
  await btn(a, 'Edit profile').click()
  await a.getByLabel('Username').fill('luna')
  await a.getByLabel('Bio', { exact: true }).fill('Following software releases')
  await btn(a, 'Nova').click()
  await btn(a, 'Save profile').click()
  await a.locator('h1').filter({ hasText: '@luna' }).waitFor()
  await a.goto(url + '#feed/challenge')
  await btn(a, 'Join challenge').click()
  await btn(a, 'Joined ✓').waitFor()
  await a.goto(url + '#feed/write/3/1')
  await a.locator('.labSides button').last().click()
  await a.getByLabel('Reasoning').fill('The next release is scheduled for later in January.')
  await btn(a, 'Publish').click()
  await a.waitForURL('**/#feed/post/*')
  const link = a.url()
  await a.locator('.reason').waitFor()
  assert.match(await a.locator('.marketInset').innerText(), /Opinion only/)
  await btn(a, 'Share prediction').click()
  const file = a.waitForEvent('download')
  await btn(a, 'Save card').click()
  assert.equal((await file).suggestedFilename(), 'orbit-prediction.png')
  await btn(a, 'Close').click()
  await a.locator('.predictLinks a').last().click()
  await a.locator('.sides button.no[aria-pressed=true]').first().waitFor()
  await b.goto(url + '#traders')
  await b.getByLabel('Find wallet or handle').fill('luna')
  await b.locator('.identityLink').filter({ hasText: '@luna' }).first().click()
  await b.locator('h1').filter({ hasText: '@luna' }).waitFor()
  await noOverflow(b)
  await b.goto(link)
  await b.locator('.reason').waitFor()
  await noOverflow(b)
  await b.locator('.prediction .watchBtn').click()
  for (const name of ['Like', 'Repost']) {
    await btn(b, name).click()
    await b.locator('[aria-label="' + name + '"][aria-pressed=true]').waitFor()
  }
  await reply(b, 'Where is the schedule?')
  await b.reload()
  await b.locator('.prediction .watchBtn[aria-pressed=true]').waitFor()
  assert.equal(await btn(b, 'Like').innerText(), '1')
  await b.goto(url + '#feed/group/Technology')
  await btn(b, 'Join group').click()
  await btn(b, 'Leave group').waitFor()
  await b.goto(url + '#feed')
  for (const tab of ['Joined', 'Following']) {
    await btn(b.locator('.feedFilter'), tab).click()
    await b.locator('.reason').first().waitFor()
    await noOverflow(b)
  }
  await a.goto(link)
  await a.reload()
  await a.locator('.replyLine').waitFor()
  // The public thread can arrive before the wallet module restores this tab.
  await a.getByLabel('Your reply').waitFor()
  await btn(a, 'Reply').click()
  await a.getByText(/Replying to .*Cancel/).waitFor()
  await reply(a, 'Check the release calendar.')
  await btn(a, 'Market alerts').click()
  const inbox = await a.locator('.socialInbox').innerText()
  for (const text of [
    'followed you',
    'liked your prediction',
    'reposted your prediction',
    'replied to you',
  ])
    assert.ok(inbox.includes(text), text)
  await btn(a, 'Mark all read').click()
  await btn(a, 'Mark all read').waitFor({ state: 'hidden' })
  await b.goto(link)
  await b.reload()
  await b.locator('.replyLine').nth(1).waitFor()
  await noOverflow(b)
  assert.deepEqual(errors, [])
  console.log(
    'Two isolated wallets passed profile, challenge, post, share card, trade path, follow, reactions, threads, community, filters and inbox checks.',
  )
} finally {
  Date.now = actual
  await browser?.close()
  await server.close()
}
