import assert from 'node:assert/strict'
import { once } from 'node:events'
import test, { after, before } from 'node:test'
import { chromium } from 'playwright-core'
import { createGameServer } from '../server.ts'
import { CARS } from '../src/game.ts'
import { COUNTDOWN, IDLE_LIMIT } from '../src/protocol.ts'

// Test the built client against an isolated server. Never touch a running room.
let server, url, browser
let offset = 0
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  })
  server = createGameServer(() => performance.now() + offset)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  url = 'http://127.0.0.1:' + server.address().port
})

after(async () => {
  await browser?.close()
  server?.close()
})

async function open(t, touch = false) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1024, height: 640 },
    hasTouch: touch,
  })
  const errors = []
  page.on('pageerror', err => errors.push(String(err)))
  page.on('response', res => {
    if (res.status() >= 400) errors.push(res.url() + ' ' + res.status())
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(url)
  await page.locator('#car-name').waitFor()
  return page
}

test('links expose absolute preview URLs before JavaScript runs and the MP3 supports seeking', async () => {
  const origin = new URL(process.env.PUBLIC_ORIGIN || url).origin
  const html = await (await fetch(url)).text()
  const card = await fetch(url + '/itsfaf.png')
  assert.equal(card.headers.get('content-type'), 'image/png')
  const png = Buffer.from(await card.arrayBuffer())
  assert.ok(html.includes(`property="og:url" content="${origin}/"`))
  assert.ok(html.includes(`property="og:image" content="${origin}/itsfaf.png"`))
  assert.ok(html.includes(`name="twitter:image" content="${origin}/itsfaf.png"`))
  assert.ok(html.includes(`property="og:image:width" content="${png.readUInt32BE(16)}"`))
  assert.ok(html.includes(`property="og:image:height" content="${png.readUInt32BE(20)}"`))
  const tls = await fetch(url + '/index.html', { headers: { 'X-Forwarded-Proto': 'https' } })
  const secure = process.env.PUBLIC_ORIGIN ? origin : origin.replace('http:', 'https:')
  assert.ok((await tls.text()).includes(`property="og:image" content="${secure}/itsfaf.png"`))

  const music = url + '/music.mp3'
  const probe = await fetch(music, { method: 'HEAD' })
  assert.equal(probe.headers.get('content-type'), 'audio/mpeg')
  const length = Number(probe.headers.get('content-length'))
  assert.ok(length > 0)
  const part = await fetch(music, { headers: { Range: 'bytes=16-31' } })
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), `bytes 16-31/${length}`)
  assert.equal((await part.arrayBuffer()).byteLength, 16)
  const invalid = await fetch(music, { headers: { Range: `bytes=${length}-` } })
  assert.equal(invalid.status, 416)
})

async function checkMusic(page, playing) {
  await page.waitForFunction(expected => {
    const track = document.querySelector('#music')
    if (!track?.loop || track.error) return false
    return expected ? !track.paused && !track.muted && track.currentTime > 1.02 : track.paused
  }, playing, { timeout: 5000 })
}

test('choose each car, drive, pause, crash, retry and return to the garage', async t => {
  const p = await open(t)
  assert.match(await p.textContent('#route-info'), /Endless/)
  assert.equal(await p.getAttribute('#music', 'preload'), 'auto')
  await p.evaluate(() => localStorage.setItem('itsfaf.fastest', '70.2'))
  for (const [i, car] of CARS.entries()) {
    await p.locator(`[data-car="${i}"]`).click()
    assert.equal(await p.textContent('#car-name'), car.name)
    assert.equal(await p.textContent('#power'), car.ability)
  }
  await p.keyboard.press('ArrowRight')
  assert.equal(await p.textContent('#car-name'), CARS[0].name)
  assert.match(await p.textContent('#garage .music-credit'), /Andrii Poradovskyi/)
  await checkMusic(p, true)
  await p.click('#audio')
  await checkMusic(p, false)
  await p.click('#audio')
  await checkMusic(p, true)
  await p.click('#controls')
  await p.click('#ok')
  const atLaunch = await p.locator('#music').evaluate(track => {
    track.addEventListener('pause', () => { track.dataset.interrupted = 'true' })
    return track.currentTime
  })
  await p.click('#solo')
  assert.equal(await p.getAttribute('#hud', 'data-view'), 'cockpit')
  await checkMusic(p, true)
  await p.keyboard.down('w')
  await p.keyboard.press('Space')
  await p.waitForFunction(() => Number(document.querySelector('#kmh').textContent) > 30)
  assert.match(await p.textContent('#power-hud'), /Nitro · /)
  await p.keyboard.press('c')
  assert.equal(await p.getAttribute('#hud', 'data-view'), 'chase')
  await p.click('#view')
  assert.equal(await p.getAttribute('#hud', 'data-view'), 'bonnet')
  await p.keyboard.press('c')
  assert.equal(await p.getAttribute('#hud', 'data-view'), 'cockpit')
  await p.keyboard.press('Escape')
  await p.locator('#resume').waitFor()
  await checkMusic(p, true)
  const paused = await p.textContent('#time')
  await p.waitForTimeout(250)
  assert.equal(await p.textContent('#time'), paused)
  await p.keyboard.press('Escape')
  await checkMusic(p, true)
  await p.waitForFunction(() => Number(document.querySelector('#kmh').textContent) > 120)
  assert.equal(await p.textContent('#milestone'), '1 KM')
  await p.locator('#cinematic').waitFor()
  await checkMusic(p, true)
  await p.locator('#app:not(.contact) #skip').waitFor()
  assert.equal(await p.isVisible('#hud'), false)
  await p.locator('#again').waitFor()
  assert.equal(await p.isVisible('#cinematic'), false)
  assert.equal(await p.textContent('#dialog h2'), 'Crashed')
  await checkMusic(p, true)
  assert.equal(await p.getAttribute('#music', 'data-interrupted'), null)
  assert.ok(await p.locator('#music').evaluate(track => track.currentTime) > atLaunch + 3)
  await p.keyboard.press('m')
  await checkMusic(p, false)
  await p.keyboard.press('m')
  await checkMusic(p, true)
  assert.match(await p.textContent('.record'), /Best distance 5,000 m/)
  await p.keyboard.press('r')
  await checkMusic(p, true)
  await p.waitForFunction(() => Number(document.querySelector('#kmh').textContent) > 5)
  await p.click('#pause')
  await p.focus('#resume')
  await p.keyboard.press('Space')
  await p.waitForFunction(() => Number(document.querySelector('#kmh').textContent) > 40)
  assert.equal(await p.textContent('#power-hud'), 'Nitro')
  await p.keyboard.up('w')
  await p.keyboard.down('s')
  await p.waitForFunction(() => document.querySelector('#kmh').textContent === '0')
  await p.keyboard.up('s')
  await p.click('#pause')
  await p.click('#quit')
  await p.locator('#garage').waitFor()
  await checkMusic(p, true)
})

test('portrait touch controls select a car and drive it', async t => {
  const p = await open(t, true)
  await p.tap('[data-car="8"]')
  await checkMusic(p, true)
  await p.tap('#solo')
  await checkMusic(p, true)
  const gas = p.locator('[data-key="ArrowUp"]')
  const box = await gas.boundingBox()
  assert.ok(box)
  const session = await p.context().newCDPSession(p)
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await p.waitForFunction(() => Number(document.querySelector('#kmh').textContent) > 15)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await p.tap('#ability')
  await p.waitForFunction(() => Number(document.querySelector('#kmh').textContent) >= 420)
  assert.match(await p.textContent('#power-hud'), /Warp/)
  await p.tap('#pause')
  await p.tap('#quit')
  await p.locator('#garage').waitFor()
})

test('two drivers race, spectate, rematch and rejoin without a phantom result', async t => {
  const [host, guest] = await Promise.all([open(t), open(t)])
  const players = [host, guest]
  for (const [i, p] of players.entries()) {
    if (i) await p.click('[data-car="9"]')
    await p.click('#multi')
    await p.fill('#driver', i ? 'Guest' : 'Host')
  }
  await host.click('#create')
  const code = (await host.textContent('#copy')).trim()
  assert.equal(code.length, 4)
  assert.ok(await host.isDisabled('#host-start'))
  await guest.fill('#code', '0000')
  await guest.click('#join')
  await guest.getByText(/Room not found/).waitFor()
  await guest.fill('#code', code.toLowerCase())
  await guest.click('#join')
  await host.locator('#host-start:enabled').waitFor()
  assert.match(await host.textContent('.players'), /Comet/)
  await host.click('#host-start')
  await Promise.all(players.map(p => p.locator('#hud').waitFor()))
  await host.keyboard.down('w')
  await host.keyboard.press('Space')
  // Stagger the launches so a slow renderer still gets a spectator frame
  // before the second driver hits the first group of traffic.
  await host.waitForFunction(() => Number(document.querySelector('#kmh').textContent) > 80)
  await guest.keyboard.down('w')
  await host.locator('#cinematic').waitFor()
  await host.keyboard.press('Space')
  const spectating = await host.waitForFunction(() => {
    if (document.querySelector('#guide').textContent !== 'Watching Guest') return false
    return { paused: document.querySelector('#music').paused }
  })
  assert.deepEqual(await spectating.jsonValue(), { paused: false })
  await guest.click('#skip')
  for (const p of players) {
    await p.locator('#leave').waitFor()
    await p.keyboard.up('w')
    assert.equal(await p.textContent('#dialog h2'), 'Round results')
    await checkMusic(p, true)
  }
  await guest.click('#pick-next')
  await guest.locator('.choose strong').filter({ hasText: 'Vortex GT' }).waitFor()
  await host.click('#host-start')
  await Promise.all(players.map(p => p.locator('#hud').waitFor()))
  await guest.keyboard.down('w')
  await host.click('#pause')
  await host.click('#quit')
  await guest.locator('#host-start:disabled').waitFor()
  await guest.keyboard.up('w')
  await host.click('#multi')
  await host.fill('#code', code)
  await host.click('#join')
  await guest.locator('#host-start:enabled').waitFor()
  for (const p of players) {
    assert.equal(await p.textContent('#dialog h2'), 'Race lobby')
    assert.doesNotMatch(await p.textContent('.players'), /0 m/)
  }
  // Skip the wait while both drivers are parked on the slip road.
  await guest.click('#host-start')
  await Promise.all(players.map(p => p.locator('#hud').waitFor()))
  offset += (COUNTDOWN + IDLE_LIMIT - 9) * 1000
  await host.locator('#guide').filter({ hasText: 'avoid retiring' }).waitFor()
  offset += 10000
  for (const p of players) {
    await p.locator('#leave').waitFor()
    assert.equal(await p.textContent('#dialog h2'), 'Round results')
    assert.match(await p.textContent('.players'), /Retired/)
    assert.equal(await p.isVisible('#cinematic'), false)
  }
  await Promise.all(players.map(p => p.click('#leave')))
})
