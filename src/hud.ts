import { CARS, type Driver } from './game.ts'
import { el, time } from './interface.ts'
import { IDLE_LIMIT, isDriving, type RoomSnapshot } from './protocol.ts'
import type { Sound } from './sound.ts'

let count = 0, misses = 0, cooldown = 0, until = 0
let observed = ''
let kilometre = 0
let idleWarning = ''

export function resetHud() {
  count = misses = cooldown = until = kilometre = 0
  observed = idleWarning = ''
  el('standings').replaceChildren()
  el('flash').textContent = ''
}

export function standings(room: RoomSnapshot, id: string) {
  const panel = el('standings')
  idleWarning = ''
  panel.replaceChildren()
  room.players.forEach((p, i) => {
    const row = document.createElement('div')
    if (id === p.id) {
      row.className = 'local'
      if (isDriving(p) && p.idle >= IDLE_LIMIT - 10) {
        idleWarning = 'Accelerate to avoid retiring in ' + Math.ceil(IDLE_LIMIT - p.idle) + 's'
      }
    }
    const info = p.retired ? 'Retired' : p.state.status === 'crashed' ? 'Out' : Math.floor(p.state.distance) + ' m'
    row.textContent = `${i + 1}  ${p.name} · ${info}`
    panel.append(row)
  })
}

export function updateHud(d: Driver, clock: number, sound: Sound, watching = '') {
  const car = CARS[d.car]
  const active = d.active > 0
  const remaining = Math.ceil(-clock)
  const km = Math.floor(d.distance / 1000)
  if (observed !== watching || clock < 0) {
    observed = watching
    kilometre = km
    misses = d.nearMisses
    cooldown = d.cooldown
    until = 0
  }
  el('time').textContent = time(d.elapsed)
  el('kmh').textContent = String(Math.round(d.speed * 3.6))
  el('metres').textContent = Math.floor(d.distance).toLocaleString('en-GB')
  el('progress').style.width = (d.distance % 1000) / 10 + '%'
  el('milestone').textContent = (km + 1) + ' KM'
  el('power-hud').textContent = car.ability + (active ? ' · ' + d.active.toFixed(1) + 's' : d.cooldown > 0 ? ' · ' + Math.ceil(d.cooldown) + 's' : '')
  el('ability').classList.toggle('cooling', !active && d.cooldown > 0)
  el('charge').style.width = (active ? d.active / car.duration : 1 - d.cooldown / car.cooldown) * 100 + '%'
  el('streaks').style.opacity = String(Math.max(0, (d.speed - 58) / 100) + (active ? .42 : 0))
  el('count').textContent = remaining > 0 ? String(remaining) : clock < .8 ? 'Go!' : ''
  el('hud').classList.toggle('watching', !!watching)
  const touch = matchMedia('(pointer:coarse)').matches
  const gas = touch ? 'Hold GAS to accelerate' : 'Hold W or ↑ to accelerate'
  const steer = touch ? 'Dodge oncoming traffic' : 'Steer with A / D or ← / →'
  el('guide').textContent = idleWarning || (watching ? 'Watching ' + watching : d.speed < 1 ? gas : d.distance < 120 ? steer : '')
  if (remaining >= 0 && remaining !== count) {
    sound.effect(remaining > 0 ? 'tick' : 'go')
    count = remaining
  }
  if (d.cooldown > cooldown + 1) sound.effect('ability')
  if (d.nearMisses > misses) {
    sound.effect('miss')
    el('flash').textContent = 'Near miss  ×' + d.nearMisses
    until = clock + .7
  }
  if (km > kilometre) {
    kilometre = km
    sound.effect('milestone')
    el('flash').textContent = km + ' KM'
    until = clock + 1.1
  }
  if (clock > until) el('flash').textContent = ''
  misses = d.nearMisses
  cooldown = d.cooldown
}
