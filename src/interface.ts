import { CARS } from './game.ts'
import { icon } from './icons.ts'

export function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}
export const pad = (n: number) => String(n).padStart(2, '0')
export function time(s: number) {
  const minutes = pad(Math.floor(s / 60) % 60)
  const seconds = pad(Math.floor(s) % 60)
  if (s >= 3600) return `${Math.floor(s / 3600)}:${minutes}:${seconds}`
  return `${minutes}:${seconds}.${pad(Math.floor(s * 100) % 100)}`
}
const classes = ['Sports coupe', 'Hot hatch', 'Sport sedan', 'Muscle car', 'Supercar', 'Rally car', 'Roadster', 'Sport wagon', 'Hypercar', 'Classic coupe']

const attribution = '?utm_source=link-attribution&amp;utm_medium=referral&amp;utm_campaign=music&amp;utm_content=610934'
export const musicCredit = `<div class="music-credit">
  ${icon('music')} Music by <a href="https://pixabay.com/users/lnplusmusic-47631836/${attribution}" target="_blank" rel="noopener noreferrer">Andrii Poradovskyi</a>
  from <a href="https://pixabay.com//${attribution}" target="_blank" rel="noopener noreferrer">Pixabay</a>
</div>`

const stat = (id: string, label: string, glyph: 'speed'|'accel'|'wheel') =>
  `<div class="stat">${icon(glyph)}<span>${label}</span><div class="segments"><div id="${id}-fill"></div></div><b id="${id}"></b></div>`

export function mount() {
  el('app').innerHTML = `
    <div id="landscape"></div>
    <div id="shade"></div>
    <canvas id="screen" aria-label="3D highway racing game"></canvas>
    <div id="garage">
      <header>
        <div class="brand" aria-label="ITSFAF — It's Fast As Fuck">
          <div><i></i>ITSFAF</div><small>IT’S FAST AS FUCK</small>
        </div>
        <nav>
          <button class="glass" id="controls" aria-label="Controls">${icon('controls')}<span>Controls</span></button>
          <button class="glass" id="audio" aria-label="Mute sound"></button>
          <button class="glass" id="fullscreen" aria-label="Full screen">${icon('expand')}</button>
        </nav>
      </header>
      <section id="specs" aria-live="polite">
        <div class="eyebrow" id="class"></div>
        <h1 id="car-name"></h1>
        <div class="stats">
          ${stat('speed','Top speed','speed')}
          ${stat('accel','Acceleration','accel')}
          ${stat('handling','Handling','wheel')}
        </div>
        <div class="ability"><div class="bolt">${icon('bolt')}</div><div>
          <h3 id="power"></h3><p id="description"></p>
        </div></div>
      </section>
      <div id="spin" title="Drag to rotate your car"></div>
      ${musicCredit}
      <footer>
        <div class="selection"><h2>Select car</h2><span id="index"></span><span>/</span>10<i></i>
          <button id="prev" aria-label="Previous car">${icon('left')}</button>
          <button id="next" aria-label="Next car">${icon('right')}</button>
        </div>
        <div id="cars">${CARS.map((car, i) => `
          <button class="tile" title="${car.name}" aria-label="${car.name}" data-car="${i}">
            <span>${pad(i + 1)}</span>
            <canvas width="300" height="131" data-index="${i}"></canvas>
          </button>`).join('')}</div>
        <div class="bottom">
          <div class="route">
            ${icon('flag')}
            <div><h3>Sunset Coast</h3><p id="route-info">Endless <em></em> Oncoming traffic</p></div>
          </div>
          <button id="multi" class="action">${icon('people')} Multiplayer</button>
          <button id="solo" class="action primary">${icon('play')} Single player</button>
        </div>
      </footer>
    </div>
    <div id="hud" hidden>
      <div id="streaks"></div>
      <div class="race-top">
        <div class="distance"><strong id="metres"></strong> M</div>
        <div class="course"><div id="progress"></div></div>
        <span id="milestone"></span>
        <strong id="time"></strong>
        <button class="glass" id="view" aria-label="Change camera">${icon('camera')}</button>
        <button class="glass" id="pause" aria-label="Pause">${icon('pause')}</button>
      </div>
      <div id="standings"></div>
      <div id="readout"><b id="kmh">0</b><i>km/h</i></div>
      <div id="count"></div><div id="guide"></div>
      <div id="flash"></div>
      <div class="driving" id="steer">
        <button data-key="ArrowLeft" aria-label="Steer left">${icon('left')}</button>
        <button data-key="ArrowRight" aria-label="Steer right">${icon('right')}</button>
      </div>
      <div class="driving" id="pedals">
        <button data-key="ArrowDown" aria-label="Brake">Brake</button>
        <button data-key="ArrowUp" aria-label="Accelerate">Gas</button>
      </div>
      <button id="ability" data-key="Space">
        <div>${icon('bolt')}<span id="power-hud"></span><kbd>Space</kbd></div>
        <div class="charge"><div id="charge"></div></div>
      </button>
    </div>
    <div id="cinematic" hidden>
      <canvas id="glass"></canvas>
      <button id="skip">Skip <kbd>Space</kbd> ${icon('accel')}</button>
    </div>
    <dialog id="dialog"></dialog>
    <div id="notice" role="status"></div>`
}

export function showCar(index: number) {
  const car = CARS[index]
  el('class').textContent = classes[index]
  el('car-name').textContent = car.name
  el('index').textContent = pad(index + 1)
  el('power').textContent = car.ability
  el('description').textContent = car.description
  const stats = [
    ['speed', car.topSpeed / 360, car.topSpeed + ' <small>km/h</small>'],
    ['accel', car.acceleration / 13, car.acceleration + ' <small>m/s²</small>'],
    ['handling', car.handling / 100, car.handling + '<small>/100</small>'],
  ] as const
  for (const [key, ratio, value] of stats) {
    el(key + '-fill').style.width = Math.round(ratio * 10) * 10 + '%'
    el(key).innerHTML = value
  }
  const buttons = el('cars').querySelectorAll('button')
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)))
}
