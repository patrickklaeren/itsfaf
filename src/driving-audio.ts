import { CARS, trafficAt, type Driver, type Traffic } from './game.ts'
import { engines, engineReading } from './engine.ts'

// One period is two crank revolutions. The firing pulses, crank harmonics and
// uneven exhaust pulses keep their pitch relationships as the engine revs.
function exhaustWave(ctx: AudioContext, cylinders: number, roughness: number) {
  const real = new Float32Array(64)
  const imag = new Float32Array(64)
  imag[2] = .46 + roughness * .68
  imag[4] = .55
  imag[Math.ceil(cylinders / 2)] += .46
  for (let i = 1; i < imag.length; i++) {
    if (i % cylinders === 0) imag[i] += cylinders / i
    real[i] = Math.sin(i * 1.73) * roughness / Math.sqrt(i)
  }
  return ctx.createPeriodicWave(real, imag)
}

function pass(ctx: AudioContext, bus: AudioNode, noise: AudioBuffer, d: Driver, car: Traffic, eta: number) {
  const now = ctx.currentTime
  const peak = now + Math.max(.018, eta)
  const end = peak + .41
  const offset = car.x - d.x
  const pan = Math.sign(offset)
  const level = Math.min(.68, 2.6 / (1.6 + Math.abs(offset))) * Math.min(1, .45 + d.speed / 90)
  const position = new StereoPannerNode(ctx)
  position.pan.setValueAtTime(pan * .29, now)
  position.pan.linearRampToValueAtTime(pan * .91, peak)
  position.pan.linearRampToValueAtTime(pan * .45, end)
  const gain = new GainNode(ctx)
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(level, peak)
  gain.gain.exponentialRampToValueAtTime(.0001, end)
  gain.connect(position).connect(bus)

  const rush = new AudioBufferSourceNode(ctx, { buffer: noise })
  const sweep = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 1 })
  sweep.frequency.setValueAtTime(880, now)
  sweep.frequency.exponentialRampToValueAtTime(3580, peak)
  sweep.frequency.exponentialRampToValueAtTime(220, end)
  rush.connect(sweep).connect(gain)
  rush.start(now, Math.random())
  rush.stop(end)

  const note = new OscillatorNode(ctx, { type: 'triangle' })
  const pitch = car.car === CARS.length ? 106 : 158 + car.car * 14
  note.frequency.setValueAtTime(pitch * (1 + d.speed / 350), now)
  note.frequency.exponentialRampToValueAtTime(pitch * .7, peak + .07)
  note.connect(new GainNode(ctx, { gain: .19 })).connect(gain)
  note.start(now)
  note.stop(end)
}

export function startDrive(ctx: AudioContext, output: GainNode, noise: AudioBuffer, initial: Driver) {
  const car = CARS[initial.car]
  const spec = engines[car.body]
  const bus = new GainNode(ctx, { gain: 0 })
  const cabin = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 154, Q: 1.6, gain: 0 })
  const outside = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 7600 })
  outside.connect(cabin).connect(bus).connect(output)
  bus.gain.setTargetAtTime(1, ctx.currentTime, .035)

  const motor = new OscillatorNode(ctx, {
    periodicWave: exhaustWave(ctx, spec.cylinders, spec.roughness), frequency: spec.idle / 120,
  })
  const intake = new OscillatorNode(ctx, { type: 'triangle', frequency: spec.idle / 30, detune: 6 })
  const spool = new OscillatorNode(ctx)
  const road = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true })
  function channel(source: AudioNode, type: BiquadFilterType, Q: number, target: AudioNode = outside) {
    const filter = new BiquadFilterNode(ctx, { type, Q })
    const amp = new GainNode(ctx, { gain: 0 })
    source.connect(filter).connect(amp).connect(target)
    return (hz: number, level: number) => {
      filter.frequency.setTargetAtTime(hz, ctx.currentTime, .045)
      amp.gain.setTargetAtTime(level, ctx.currentTime, .024)
    }
  }
  const exhaust = channel(motor, 'lowpass', -1.2)
  const induction = channel(intake, 'lowpass', 1.4, cabin)
  const turbo = channel(spool, 'lowpass', 0, cabin)
  const rumble = channel(road, 'bandpass', 1.5)
  const wind = channel(road, 'lowpass', -5)
  const tyres = channel(road, 'bandpass', 10)
  const hiss = channel(road, 'bandpass', 1.3)
  const sources = [motor, intake, spool, road]
  for (const source of sources) source.start()

  let gear = engineReading(initial).gear
  let shiftingUntil = 0
  let loaded = false
  let lastPop = -1
  const passed = new Set<number>()

  function pop(down: boolean) {
    const now = ctx.currentTime
    if (now - lastPop < .14) return
    lastPop = now
    const knock = new OscillatorNode(ctx, { type: 'triangle' })
    knock.frequency.setValueAtTime(down ? 196 : 133, now)
    knock.frequency.exponentialRampToValueAtTime(46, now + .13)
    const crackle = new AudioBufferSourceNode(ctx, { buffer: noise })
    const filter = new BiquadFilterNode(ctx, { frequency: down ? 2400 : 1180 })
    const gain = new GainNode(ctx, { gain: 0 })
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(down ? .4 : .27, now + .005)
    gain.gain.exponentialRampToValueAtTime(.002, now + .12)
    knock.connect(gain)
    crackle.connect(filter).connect(gain)
    gain.connect(outside)
    knock.start(now)
    crackle.start(now, Math.random())
    knock.stop(now + .13)
    crackle.stop(now + .13)
  }

  function update(d: Driver, throttle: boolean, braking: boolean, cockpit: boolean, seed: number) {
    const { rpm, redline, gear: nextGear } = engineReading(d)
    const revs = rpm / redline
    const now = ctx.currentTime
    const speed = Math.min(1.25, d.speed / 91)
    const load = throttle && !braking
    const boost = d.active > 0 && ['Nitro', 'Power shift', 'Slingshot', 'Warp'].includes(car.ability)
    if (gear !== nextGear) {
      pop(nextGear < gear)
      shiftingUntil = now + (nextGear < gear ? .055 : .098)
      gear = nextGear
    } else if (loaded && !load && revs > .63) pop(true)
    loaded = load
    const shift = now < shiftingUntil
    const power = load && !shift
    const idle = Math.max(0, 1 - d.speed / 6)
    const flutter = Math.sin(now * 27) * (idle * .029 + .003) + Math.sin(now * 71) * .002
    const pitch = rpm / 120 * (1 + flutter)
    motor.frequency.setTargetAtTime(pitch, now, shift ? .023 : .046)
    intake.frequency.setTargetAtTime(pitch * 4, now, .054)
    spool.frequency.setTargetAtTime(330 + revs * 1040 + (boost ? 315 : 0), now, .14)
    // The windscreen attenuates high frequencies. The intake and transmission
    // stay audible inside, with a small bass resonance from the closed cabin.
    outside.frequency.setTargetAtTime(cockpit ? 2350 : 9600, now, .085)
    cabin.gain.setTargetAtTime(cockpit ? 3.8 : 0, now, .08)
    exhaust(350 + revs * (power ? 2950 : 1030), power ? .185 : shift ? .055 : .094)
    induction(300 + revs * 1300, (cockpit ? .075 : .047) * (power ? 1 : .5))
    turbo(2150, (power ? spec.turbo * revs * .013 : 0) + (boost ? .015 : 0))
    rumble(86 + speed * 96, speed * .18 + .055 * revs)
    wind(400 + speed * 1850, (cockpit ? .145 : .23) * speed)
    const slip = Math.min(1, speed * ((braking ? 1.7 : 0) + Math.abs(d.steer) * 1.05))
    tyres(1060 + Math.sin(now * 41) * 118 - slip * 210, slip * .7)
    hiss(2100 + speed * 480, slip * .11 + (boost ? .115 : 0) + (shift ? spec.turbo * .2 : 0))

    const nearby = trafficAt(d.elapsed, d.distance - 6, d.distance + 31, seed)
    for (const id of passed) {
      if (!nearby.some(other => other.id === id)) passed.delete(id)
    }
    for (const other of nearby) {
      if (passed.has(other.id)) continue
      const eta = (other.distance - d.distance) / (d.speed + other.speed)
      if (eta > .21 || eta < -.07) continue
      passed.add(other.id)
      pass(ctx, outside, noise, d, other, eta)
    }
  }

  function stop() {
    bus.gain.setTargetAtTime(0, ctx.currentTime, .015)
    for (const source of sources) source.stop(ctx.currentTime + .095)
  }

  return { car: initial.car, update, stop }
}
