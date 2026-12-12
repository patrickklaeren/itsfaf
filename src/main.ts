import './style.css'
import './race.css'
import { CARS, DT, createDriver, stepDriver, type Driver } from './game.ts'
import { Studio } from './studio.ts'
import { Race } from './race.ts'
import { el, mount, showCar } from './interface.ts'
import { icon } from './icons.ts'
import { Online } from './online.ts'
import { COUNTDOWN, isDriving, type RoomSnapshot } from './protocol.ts'
import { Controls } from './input.ts'
import { Sound } from './sound.ts'
import { dialog, help, lobby, multiplayer, pauseMenu, read, record, save, summary } from './panels.ts'
import { resetHud, standings, updateHud } from './hud.ts'
import { showImpact, hideImpact } from './impact.ts'
import { CRASH_LENGTH, CUT } from './wreckage.ts'

function init() {
  mount()
  try {
    return new Studio(el('screen'))
  } catch (error) {
    sound.mute(true)
    el('app').innerHTML = '<div id="landscape"></div><div id="shade"></div><div id="notice">ITSFAF needs WebGL 2. Enable hardware acceleration in your browser and reload the game.</div>'
    throw error
  }
}
// Start the soundtrack before building the garage and its lighting.
let muted = read('muted') === 'true'
const sound = new Sound(el<HTMLAudioElement>('music'), muted)
const studio = init()
const online = new Online(receiveRoom, onlineError)
const controls = new Controls(() => {
  if (racing && online.room && !dialog().open) online.controls(controls.read(false))
})
let selected = 0
let track: Race
let racing = false
let ended = false
let paused = false
let driver: Driver
let seed = 0
let clock = 0
let last = performance.now()
let wasOut = false
let collision: { state: Driver, began: number, personalBest: boolean } | undefined

function select(index: number, click = true) {
  selected = (index + CARS.length) % CARS.length
  studio.select(selected)
  showCar(selected)
  if (click) sound.effect('select')
}

function updateAudio() {
  el('audio').innerHTML = icon(muted ? 'mute' : 'volume')
  el('audio').setAttribute('aria-label', muted ? 'Enable sound' : 'Mute sound')
  save('muted', String(muted))
}

function toggleSound() {
  muted = !muted
  sound.mute(muted)
  updateAudio()
  if (!muted) sound.effect('select')
}

function home() {
  clearImpact()
  sound.stop()
  online.leave()
  dialog().close()
  controls.clear()
  racing = paused = ended = false
  el('garage').hidden = false
  el('hud').hidden = true
  el('app').classList.remove('racing')
  studio.resize()
}

function start(solo: boolean, retry = false) {
  clearImpact()
  dialog().close()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  controls.clear(retry)
  racing = true
  paused = ended = wasOut = false
  if (solo) seed = retry ? seed : crypto.getRandomValues(new Uint32Array(1))[0]
  else seed = online.room!.seed
  clock = retry ? -.8 : -COUNTDOWN
  driver = createDriver(selected)
  el('garage').hidden = true
  el('hud').hidden = false
  el('app').classList.add('racing')
  el('pause').setAttribute('aria-label', solo ? 'Pause' : 'Race menu')
  resetHud()
  studio.resize(true)
  track ??= new Race(studio)
  track.reset(driver)
  updateView()
  sound.effect('start')
  last = performance.now()
}

function updateView() {
  el('hud').dataset.view = track.view
  el('view').title = 'Change camera (C) · ' + track.view
}

function cycleCamera() {
  if (collision || ended) return
  track.cycleView()
  updateView()
}

function resume() {
  dialog().close()
  paused = false
  last = performance.now()
}

function pause() {
  if (!racing || ended || collision || dialog().open) return
  sound.stop()
  paused = !online.room
  controls.clear(paused)
  online.controls(controls.read())
  pauseMenu(paused, resume, home, () => start(true, true), toggleSound, muted)
}

function clearImpact() {
  if (!collision) return
  collision = undefined
  track.clearWreck()
  sound.cancelCrash()
  hideImpact()
}

function finishImpact() {
  if (!collision) return
  const { state, personalBest } = collision
  clearImpact()
  if (!online.room) {
    el('hud').hidden = true
    summary(state, personalBest, () => start(true, true), home)
  } else if (online.room.phase === 'results') {
    showLobby(online.room)
  } else {
    const lead = online.room.players.find(isDriving)
    if (lead) track.reset(lead.state)
  }
}

function impact(d: Driver) {
  sound.stop()
  dialog().close()
  controls.clear(true)
  showImpact(track.view === 'cockpit', seed)
  collision = { state: d, began: performance.now(), personalBest: !online.room && record(d) }
  sound.effect('crash')
}

function showLobby(room: RoomSnapshot) {
  if (racing) {
    sound.stop()
    racing = false
    el('hud').hidden = true
    el('garage').hidden = false
    el('app').classList.remove('racing')
    studio.resize()
  }
  lobby(online, room, home)
}

function receiveRoom(room: RoomSnapshot, previous?: RoomSnapshot) {
  const mine = room.players.find(p => p.id === online.id)!
  if (mine.car !== selected) select(mine.car, false)
  if (room.phase === 'countdown' && previous?.phase !== 'countdown') start(false)
  if (racing && !isDriving(mine) && !wasOut) {
    wasOut = true
    if (mine.retired) {
      sound.stop()
      dialog().close()
      controls.clear()
      const lead = room.players.find(isDriving)
      if (lead) track.reset(lead.state)
    } else {
      // Use the exact server collision pose. Prediction may lag by several metres.
      track.render(mine.state, seed, 0, false, [])
      impact(mine.state)
    }
  }
  // Keep receiving the race even if the film is playing. A rematch cuts
  // straight to the synchronised countdown, without holding up the host.
  if (collision) return
  if (room.phase === 'lobby' || room.phase === 'results') return showLobby(room)
  standings(room, online.id)
}

function onlineError(message: string, disconnected: boolean) {
  if (!disconnected && el('lobby-info')) {
    el('lobby-info').textContent = message
    return
  }
  const code = el<HTMLInputElement>('code')?.value
  home()
  multiplayer(online, selected, home, code, message)
}

function renderRace(dt: number) {
  const room = online.room
  const input = controls.read(clock + dt >= driver.elapsed + DT || !!room)
  if (dialog().open) controls.clear()
  let target = online.id
  let watching = ''
  if (room) {
    online.controls(dialog().open ? controls.read() : input)
    if (wasOut) {
      const next = room.players.find(isDriving)
      if (next) {
        target = next.id
        watching = next.name
      }
    }
    driver = online.predict(target)
    clock = room.elapsed < 0 ? room.elapsed : driver.elapsed
  } else {
    clock += dt
    while (driver.elapsed + DT <= clock && driver.status === 'racing') stepDriver(driver, input, seed)
  }
  const rivals = room?.players.filter(p => p.id !== target && isDriving(p))
    .map(p => ({ id: p.id, name: p.name, state: online.predict(p.id) })) ?? []
  track.render(driver, seed, dt, input.brake && !watching, rivals)
  if (!dialog().open) sound.drive(driver, watching ? driver.speed > 0 : input.throttle,
    input.brake && !watching, track.view === 'cockpit', seed)
  updateHud(driver, clock, sound, watching)
  if (!room && driver.status !== 'racing') {
    ended = true
    impact(driver)
  }
}

function draw(now: number) {
  const dt = Math.max(0, Math.min(.25, (now - last) / 1000))
  last = now
  if (collision) {
    const seconds = (now - collision.began) / 1000
    if (seconds >= CUT) {
      el('app').classList.remove('contact')
      track.renderWreck(collision.state, seed, seconds)
    }
    if (seconds >= CRASH_LENGTH) finishImpact()
  } else if (!racing) studio.render(dt)
  else if (!paused && !ended) renderRace(dt)
  requestAnimationFrame(draw)
}

// Mouse presses and touch releases can unlock playback at different times.
function retryMusic(e: PointerEvent) {
  if (!(e.target instanceof Element && e.target.closest('#audio, #sound-toggle'))) sound.syncMusic()
}
window.addEventListener('pointerdown', e => {
  retryMusic(e)
  sound.unlock()
})
window.addEventListener('pointerup', e => {
  if (e.pointerType !== 'mouse') retryMusic(e)
})
window.addEventListener('keydown', e => {
  if (!e.repeat && e.code !== 'KeyM') sound.syncMusic()
  if (e.altKey || e.metaKey || e.ctrlKey || e.target instanceof HTMLInputElement) return
  sound.unlock()
  if (e.code === 'KeyM' && !e.repeat) {
    const pauseToggle = el('sound-toggle')
    if (dialog().open && pauseToggle) pauseToggle.click()
    else toggleSound()
    return
  }
  if (dialog().open) {
    if (e.code === 'KeyR' && el('again') && !e.repeat) el('again').click()
    return
  }
  if (racing) {
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space','Escape'].includes(e.code)) e.preventDefault()
    if (e.repeat) return
    if (collision && ['Space','Escape','Enter'].includes(e.code)) {
      e.preventDefault()
      finishImpact()
      return
    }
    if (e.code === 'Escape' || e.code === 'KeyP') pause()
    if (e.code === 'KeyC') cycleCamera()
    if (e.code === 'KeyR' && !online.room) start(true, true)
  } else {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') select(selected - 1)
    if (e.code === 'ArrowRight' || e.code === 'KeyD') select(selected + 1)
    if (e.code === 'Enter' && !e.repeat && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) start(true)
  }
})
document.addEventListener('visibilitychange', () => sound.syncMusic())
window.addEventListener('blur', () => {
  controls.clear()
  if (online.room) online.controls(controls.read())
  else pause()
})
window.addEventListener('resize', () => studio.resize(racing))
el('prev').onclick = () => select(selected - 1)
el('next').onclick = () => select(selected + 1)
el('cars').querySelectorAll('button').forEach((button, index) => button.onclick = () => select(index))
el('audio').onclick = toggleSound
el('controls').onclick = help
el('solo').onclick = () => start(true)
el('multi').onclick = () => multiplayer(online, selected, home)
el('view').onclick = cycleCamera
el('skip').onclick = finishImpact
el('pause').onclick = pause
el('fullscreen').hidden = !document.fullscreenEnabled
el('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    el('notice').textContent = 'Full screen unavailable in this browser'
    setTimeout(() => el('notice').textContent = '', 2200)
  }
}
document.onfullscreenchange = () => {
  el('fullscreen').innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand')
  el('fullscreen').setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen')
}
const spin = el('spin')
let origin = 0
spin.onpointerdown = e => {
  spin.setPointerCapture(e.pointerId)
  origin = studio.angle + e.clientX / innerWidth * 7
}
spin.onpointermove = e => {
  if (spin.hasPointerCapture(e.pointerId)) studio.targetAngle = origin - e.clientX / innerWidth * 7
}
updateAudio()
studio.queuePreviews([...el('cars').querySelectorAll('canvas')])
select(0, false)
requestAnimationFrame(draw)
