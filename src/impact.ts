import { el } from './interface.ts'

// Build the fracture along irregular radial paths, joining just some of the
// neighbouring cracks into chips. This layer stays on the windscreen only.
function fracture(seed: number) {
  const screen = el<HTMLCanvasElement>('glass')
  const ratio = Math.min(1.35, devicePixelRatio)
  screen.width = innerWidth * ratio
  screen.height = innerHeight * ratio
  const ctx = screen.getContext('2d')!
  const hash = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const x = screen.width * (.4 + hash() * .2)
  const y = screen.height * .405
  const reach = Math.hypot(screen.width, screen.height)
  const rays = 32
  const crack = Array.from({ length: rays }, (_, i) => {
    const angle = Math.PI * 2 * (i + hash() * .77) / rays
    return Array.from({length: 14}, (_, j) => {
      const r = reach * (j / 13) ** 2 * (.75 + hash() * .35)
      const a = angle + (hash() - .5) * .102
      return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) * .73 }
    })
  })
  ctx.lineJoin = 'round'
  for (const [i, ray] of crack.entries()) {
    const next = crack[(i + 1) % rays]
    for (let j = 1; j < ray.length; j++) {
      const p = ray[j], q = ray[j - 1]
      ctx.beginPath()
      ctx.moveTo(q.x, q.y)
      ctx.lineTo(p.x,p.y)
      if (hash() * j < 1.6) {
        ctx.lineTo(next[j].x,next[j].y)
        ctx.fillStyle = hash() > .5 ? '#ffffff33' : '#0e172655'
        ctx.fill()
      }
      ctx.strokeStyle = '#1d1e28a8'
      ctx.lineWidth = ratio * (1.2 + 4 / j)
      ctx.stroke()
      ctx.strokeStyle = '#e8f8ffc9'
      ctx.lineWidth *= .52
      ctx.stroke()
    }
  }
}

export function showImpact(cockpit: boolean, seed: number) {
  el('hud').hidden = true
  el('cinematic').hidden = false
  el('glass').hidden = !cockpit
  if (cockpit) fracture(seed)
  el('app').classList.add('contact')
}

export function hideImpact() {
  el('app').classList.remove('contact')
  el('cinematic').hidden = true
  el('hud').hidden = false
}
