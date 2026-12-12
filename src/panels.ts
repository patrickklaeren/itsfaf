import { icon } from './icons.ts'
import { el, musicCredit, time } from './interface.ts'
import { CARS, type Driver } from './game.ts'
import { CODE_LENGTH, IDLE_LIMIT, MAX_NAME, MAX_PLAYERS, type RoomSnapshot } from './protocol.ts'
import type { Online } from './online.ts'

export const dialog = () => el<HTMLDialogElement>('dialog')
export function read(key: string) {
  try { return localStorage.getItem('itsfaf.' + key) ?? '' } catch { return '' }
}
export function save(key: string, value: string) {
  try { localStorage.setItem('itsfaf.' + key, value) } catch { /* Storage can be disabled. */ }
}

function openPanel(title: string, content: string, close: () => void, label = 'Sunset Coast') {
  const panel = dialog()
  panel.innerHTML = `<button class="glass close" id="close" aria-label="Close">${icon('close')}</button>
    <div class="eyebrow">${label}</div>
    <h2>${title}</h2>${content}${musicCredit}`
  panel.oncancel = e => { e.preventDefault(); close() }
  el('close').onclick = close
  if (!panel.open) panel.showModal()
  panel.scrollTop = 0
}

export function help() {
  const keys = [
    ['Accelerate', 'W', '↑'], ['Brake', 'S', '↓'], ['Steer', 'A D', '← →'],
    ['Ability / skip crash', 'Space'], ['Change camera', 'C'], ['Restart solo run', 'R'],
    ['Pause / menu', 'Esc'],
  ]
  const close = () => dialog().close()
  openPanel('Controls', `
    <p>Drive as far as you can. Traffic gets heavier as you go. The yellow bar tracks each kilometre. In multiplayer, you can pass through other racers.</p>
    <div class="keys">${keys.map(([action, key, alt]) => `<div><span>${action}</span>
      <kbd>${key}</kbd>${alt ? ` or <kbd>${alt}</kbd>` : ''}</div>`).join('')}</div>
    <p class="fine">Drag the car to rotate it. On touchscreens, hold the on-screen controls to drive.</p>
    <button id="ok" class="action primary">Got it</button>`, close, 'How to play')
  el('ok').onclick = close
}

export function pauseMenu(solo: boolean, resume: () => void, quit: () => void, restart: () => void, toggle: () => void, muted: boolean) {
  openPanel(solo ? 'Paused' : 'Race menu', `
    ${solo ? '' : `<p>The race continues while this menu is open. Stopping for ${IDLE_LIMIT} seconds ends your run.</p>`}
    <button class="action primary" id="resume">${icon('play')} Resume</button>
    ${solo ? `<button class="action" id="again">${icon('restart')} Restart</button>` : ''}
    <button class="action" id="sound-toggle"></button>
    <button class="action" id="quit">${solo ? 'Back to garage' : 'Leave room'}</button>`, resume)
  el('resume').onclick = resume
  if (solo) el('again').onclick = restart
  el('quit').onclick = quit
  const update = () => { el('sound-toggle').innerHTML = muted ? icon('volume') + ' Enable sound' : icon('mute') + ' Mute sound' }
  el('sound-toggle').onclick = () => { toggle(); muted = !muted; update() }
  update()
}

function bestDistance() {
  // A saved time from the original course is a completed five-kilometre run.
  return Math.max(Number(read('furthest')) || 0, read('fastest') ? 5000 : 0)
}

export function record(d: Driver) {
  if (d.distance <= bestDistance()) return false
  save('furthest', String(d.distance))
  return true
}

export function summary(d: Driver, best: boolean, restart: () => void, home: () => void) {
  const pb = 'Best distance ' + Math.floor(bestDistance()).toLocaleString('en-GB') + ' m'
  openPanel('Crashed', `
    <div class="facts">
      <div>Distance<b>${Math.floor(d.distance).toLocaleString('en-GB')} m</b></div><div>Time<b>${time(d.elapsed)}</b></div>
      <div>Top speed<b>${Math.round(d.peak * 3.6)} km/h</b></div><div>Near misses<b>${d.nearMisses}</b></div>
    </div>
    <p class="record">${icon('trophy')} ${best ? 'Personal best' : pb}</p>
    <button id="again" class="action primary">${icon('restart')} Race again <kbd>R</kbd></button>
    <button id="quit" class="action">Back to garage</button>`, home, CARS[d.car].name)
  el('again').onclick = restart
  el('quit').onclick = home
  el('again').focus()
}

export function multiplayer(online: Online, car: number, home: () => void, code = '', error = '') {
  openPanel('Multiplayer', `
    <p>Race with up to ${MAX_PLAYERS} drivers. Share your four-character room code so friends on the same server can join.</p>
    <label for="driver">Driver name</label><input id="driver" maxlength="${MAX_NAME}" autocomplete="off" placeholder="Driver">
    <button class="action primary" id="create">${icon('people')} Create room</button>
    <div class="or">or join a room</div>
    <div class="inline"><input id="code" aria-label="Room code" placeholder="Code" autocomplete="off" autocapitalize="characters" maxlength="${CODE_LENGTH}">
      <button class="action" id="join">Join</button></div><p class="error" role="alert" id="error"></p>`,
    home, CARS[car].name)
  const name = el<HTMLInputElement>('driver'), room = el<HTMLInputElement>('code')
  name.value = read('name')
  room.value = code
  el('error').textContent = error
  const connect = (join: boolean) => {
    const code = room.value.trim().toUpperCase()
    if (join && code.length !== CODE_LENGTH) {
      el('error').textContent = 'Enter the four-character room code.'
      return room.focus()
    }
    const driver = name.value.trim() || 'Driver'
    save('name', driver)
    el<HTMLButtonElement>('create').disabled = el<HTMLButtonElement>('join').disabled = true
    el('error').textContent = 'Connecting…'
    online.connect(join ? { type: 'join', name: driver, code, car } : { type: 'create', name: driver, car })
  }
  el('join').onclick = () => connect(true)
  el('create').onclick = () => connect(false)
  room.onkeydown = e => { if (e.key === 'Enter') el('join').click() }
  name.onkeydown = e => { if (e.key === 'Enter') el(room.value ? 'join' : 'create').click() }
}

export function lobby(online: Online, room: RoomSnapshot, home: () => void) {
  const host = room.host === online.id
  // A driver arriving between rounds has no result to rank. Reopen the
  // lobby for the new roster instead of showing the newcomer in last place.
  const results = room.phase === 'results' && room.players.every(p => p.state.elapsed > 0)
  const me = room.players.find(p => p.id === online.id)!
  const ready = room.players.length >= 2
  openPanel(results ? 'Round results' : 'Race lobby', `
    <div class="room-code">Room code <button id="copy" title="Copy room code">${room.code} ${icon('copy')}</button></div>
    <div class="players">${room.players.map((p, i) => `<div>
      <i style="background:${CARS[results ? p.state.car : p.car].color}"></i>
      <b>${results ? i+1+'. ' : ''}<span class="username"></span>${p.id === online.id ? ' (you)' : ''}</b>
      <span>${results ? (p.retired ? 'Retired · ' : '') + Math.floor(p.state.distance).toLocaleString('en-GB') + ' m' : CARS[p.car].name}</span>
      ${!results && room.host === p.id ? '<small>HOST</small>' : ''}
    </div>`).join('')}</div>
    <div class="choose">
      <button id="pick-prev" aria-label="Previous car">${icon('left')}</button>
      <div><strong>${CARS[me.car].name}</strong> · ${CARS[me.car].ability}</div>
      <button id="pick-next" aria-label="Next car">${icon('right')}</button>
    </div>
    <p class="fine" id="lobby-info">Furthest wins. Stop for ${IDLE_LIMIT}s and you retire.
      ${!ready ? 'Waiting for another driver…' : host ? '' : 'Waiting for the host to start…'}</p>
    ${host ? `<button id="host-start" class="action primary" ${ready ? '' : 'disabled'}>${icon('play')} ${results ? 'Race again' : 'Start race'}</button>` : ''}
    <button class="action" id="leave">Leave room</button>`, home, `${room.players.length} / ${MAX_PLAYERS} drivers`)
  dialog().querySelectorAll('.username').forEach((node, i) => node.textContent = room.players[i].name)
  el('leave').onclick = home
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(room.code)
      el('copy').textContent = 'Copied'
    } catch {
      el('lobby-info').textContent = 'Share this room code with your friends — ' + room.code
    }
  }
  if (host) el('host-start').onclick = () => online.send({ type: 'start' })
  el('pick-prev').onclick = () => online.send({ type: 'car', car: (me.car + 9) % CARS.length })
  el('pick-next').onclick = () => online.send({ type: 'car', car: (me.car + 1) % CARS.length })
}
