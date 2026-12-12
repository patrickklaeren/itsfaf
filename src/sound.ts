import type { Driver } from './game.ts'
import { startDrive } from './driving-audio.ts'
import { renderImpact } from './impact-audio.ts'

type Effect = 'select' | 'start' | 'tick' | 'go' | 'ability' | 'miss' | 'crash' | 'milestone'
const volume = .62

export class Sound {
  private context?: AudioContext
  private output!: GainNode
  private noise!: AudioBuffer
  private engine?: ReturnType<typeof startDrive>
  private impact?: AudioBuffer
  private crash?: { source: AudioBufferSourceNode, gain: GainNode }
  private muted = false
  private readonly music: HTMLAudioElement

  constructor(music: HTMLAudioElement, muted: boolean) {
    this.music = music
    this.muted = muted
    music.volume = .32
    // Skip the quiet lead-in on the first play only. Keep the full track
    // for subsequent loops and preserve the position when unmuting.
    const skipIntro = () => { music.currentTime = 1 }
    if (music.readyState >= HTMLMediaElement.HAVE_METADATA) skipIntro()
    else music.addEventListener('loadedmetadata', skipIntro, { once: true })
    this.syncMusic()
  }

  syncMusic() {
    const music = this.music
    if (this.muted || document.hidden) {
      if (!music.paused) music.pause()
    } else if (music.paused) {
      // If the browser blocks autoplay, the first user gesture retries.
      void music.play().catch(() => {})
    }
  }

  unlock() {
    if (typeof AudioContext === 'undefined') return
    if (!this.context) {
      try {
        const ctx = new AudioContext()
        this.output = new GainNode(ctx, { gain: this.muted ? 0 : volume })
        // Leave the engine dynamics intact and tame overlapping impact transients.
        const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, knee: 4, ratio: 10, attack: .002, release: .15 })
        this.output.connect(limiter).connect(ctx.destination)
        this.noise = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate)
        for (let c = 0; c < 2; c++) {
          const channel = this.noise.getChannelData(c)
          for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1
        }
        this.context = ctx
        this.prepareCrash()
      } catch {
        return // Audio may be unavailable or disabled on this device.
      }
    }
    if (this.context.state !== 'running') void this.context.resume().catch(() => {})
  }

  mute(muted: boolean) {
    this.muted = muted
    this.syncMusic()
    if (muted) {
      this.stop()
      this.cancelCrash()
    }
    if (this.context) this.output.gain.setTargetAtTime(muted ? 0 : volume, this.context.currentTime, 0.01)
  }

  drive(driver: Driver, throttle: boolean, braking: boolean, cockpit = false, seed = 0) {
    const ctx = this.context
    if (this.muted || !ctx || ctx.state !== 'running') return
    if (driver.status !== 'racing') return this.stop()
    if (this.engine?.car !== driver.car) {
      this.stop()
      this.engine = startDrive(ctx, this.output, this.noise, driver)
    }
    this.engine.update(driver, throttle, braking, cockpit, seed)
  }

  stop() {
    this.engine?.stop()
    this.engine = undefined
  }

  private prepareCrash() {
    try {
      const worker = new Worker(new URL('./impact.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => this.cacheCrash(data)
      worker.onerror = () => worker.terminate()
    } catch {
      // When workers are blocked, the first crash renders the same buffer inline.
    }
  }

  private cacheCrash({ rate, left, right }: ReturnType<typeof renderImpact>) {
    const buffer = this.context!.createBuffer(2, left.length, rate)
    buffer.copyToChannel(left, 0)
    buffer.copyToChannel(right, 1)
    this.impact = buffer
    return buffer
  }

  cancelCrash() {
    if (!this.crash || !this.context) return
    const now = this.context.currentTime
    this.crash.gain.gain.setTargetAtTime(0, now, .006)
    this.crash.source.stop(now + .04)
    this.crash = undefined
  }

  effect(kind: Effect) {
    const ctx = this.context
    if (this.muted || !ctx) return
    const now = ctx.currentTime
    const tone = (from: number, to: number, length: number, level: number, delay = 0) => {
      const start = now + delay
      const oscillator = new OscillatorNode(ctx, { type: 'triangle', frequency: from })
      oscillator.frequency.setValueAtTime(from, start)
      oscillator.frequency.exponentialRampToValueAtTime(to, start + length)
      const amp = new GainNode(ctx, { gain: 0 })
      amp.gain.setValueAtTime(0, start)
      amp.gain.linearRampToValueAtTime(level, start + 0.005)
      amp.gain.exponentialRampToValueAtTime(0.0001, start + length)
      oscillator.connect(amp).connect(this.output)
      oscillator.start(start)
      oscillator.stop(start + length)
    }
    const sweep = (from: number, to: number, length: number, level: number, attack: number) => {
      const source = new AudioBufferSourceNode(ctx, { buffer: this.noise })
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: from, Q: 2 })
      filter.frequency.setValueAtTime(from, now)
      filter.frequency.exponentialRampToValueAtTime(to, now + length)
      const amp = new GainNode(ctx, { gain: 0 })
      amp.gain.setValueAtTime(0, now)
      amp.gain.linearRampToValueAtTime(level, now + attack)
      amp.gain.exponentialRampToValueAtTime(0.0001, now + length)
      source.connect(filter).connect(amp).connect(this.output)
      source.start(now, Math.random())
      source.stop(now + length)
    }
    switch (kind) {
      case 'select':
        tone(1120, 420, 0.065, 0.2)
        tone(260, 110, 0.09, 0.2)
        break
      case 'start':
        this.cancelCrash()
        sweep(4500, 380, 0.42, 0.42, 0.06)
        tone(220, 440, 0.29, 0.28)
        tone(660, 660, 0.32, 0.17, 0.08)
        break
      case 'tick':
        tone(440, 440, 0.18, 0.28)
        break
      case 'go':
        tone(880, 880, 0.48, 0.36)
        tone(1320, 1320, 0.36, 0.17)
        break
      case 'ability':
        sweep(400, 7200, .83, .71, .19)
        tone(126, 48, .42, .38)
        tone(230, 1890, .65, .21, .05)
        break
      case 'miss':
        tone(880, 1320, .16, .13)
        tone(1320, 1320, .21, .1, .067)
        break
      case 'crash': {
        this.stop()
        this.cancelCrash()
        const buffer = this.impact ?? this.cacheCrash(renderImpact())
        const source = new AudioBufferSourceNode(ctx, { buffer })
        const gain = new GainNode(ctx)
        this.crash = { source, gain }
        source.onended = () => {
          if (this.crash?.source === source) this.crash = undefined
        }
        source.connect(gain).connect(this.output)
        source.start()
        break
      }
      case 'milestone':
        for (const [i, note] of [440, 554, 660, 880, 1320].entries()) tone(note, note, 0.65, 0.26, i * 0.105)
        break
    }
  }
}
