import type { Input } from './game.ts'

export class Controls {
  private held = new Set<string>()
  private touches = new Map<number, string>()
  private tap = false

  constructor(change: () => void) {
    const mapped = ['KeyW','KeyA','KeyS','KeyD','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']
    window.addEventListener('keydown', e => {
      if (e.repeat || !mapped.includes(e.code) || document.querySelector('dialog[open]')) return
      this.held.add(e.code)
      if (e.code === 'Space') this.tap = true
      change()
    })
    window.addEventListener('keyup', e => {
      if (this.held.delete(e.code)) change()
    })
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-key]')) {
      const key = button.dataset.key!
      button.onpointerdown = e => {
        e.preventDefault()
        button.setPointerCapture(e.pointerId)
        this.touches.set(e.pointerId, key)
        if (key === 'Space') this.tap = true
        button.classList.add('held')
        change()
      }
      button.onlostpointercapture = e => {
        this.touches.delete(e.pointerId)
        button.classList.remove('held')
        change()
      }
      button.oncontextmenu = e => e.preventDefault()
    }
  }

  clear(keepDrivingKeys = false) {
    if (!keepDrivingKeys) this.held.clear()
    this.held.delete('Space')
    this.touches.clear()
    this.tap = false
    for (const b of document.querySelectorAll('.held')) b.classList.remove('held')
  }

  read(consume = true): Input {
    const keys = new Set([...this.held, ...this.touches.values()])
    const down = (key: string, alt: string) => keys.has(key) || keys.has(alt)
    const ability = this.tap || keys.has('Space')
    if (consume) this.tap = false
    return {
      throttle: down('KeyW','ArrowUp'),
      brake: down('KeyS','ArrowDown'),
      steer: Number(down('KeyD','ArrowRight')) - Number(down('KeyA','ArrowLeft')),
      ability,
    }
  }
}
