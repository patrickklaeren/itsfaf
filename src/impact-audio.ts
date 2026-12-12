// Render once. A single stereo source then drives the entire wreck, so skipping
// the cinematic also stops all future hits, glass, echoes and fire immediately.
export function renderImpact() {
  const rate = 44100
  const left = new Float32Array(Math.round(3.16 * rate))
  const right = new Float32Array(left.length)
  let seed = 0x54ef2
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  function layer(at: number, seconds: number, level: number, pan: number, sample: (t: number) => number) {
    const l = level * Math.sqrt((1 - pan) / 2)
    const r = level * Math.sqrt((1 + pan) / 2)
    const first = Math.round(at * rate)
    const length = Math.min(Math.round(seconds * rate), left.length - first)
    for (let i = 0; i < length; i++) {
      const value = sample(i / length) * Math.min(1, i / 30, (length - i) / 120)
      left[first + i] += value * l
      right[first + i] += value * r
    }
  }

  // Pitch falls fastest at the onset of each impact.
  function ring(at: number, seconds: number, level: number, pan: number, from: number, to: number) {
    let phase = 0
    layer(at, seconds, level, pan, t => {
      phase += Math.PI * 2 / rate * (to + (from - to) * Math.exp(-13 * t))
      return Math.sin(phase) * Math.exp(-5 * t)
    })
  }

  function burst(at: number, seconds: number, level: number, pan: number, hz: number, decay = 6) {
    let low = 0
    const a = 1 - Math.exp(-2 * Math.PI * hz / rate)
    const normal = Math.sqrt((2 - a) / a)
    layer(at, seconds, level * normal, pan, t => {
      low += a * (random() * 2 - 1 - low)
      return low * Math.exp(-decay * t)
    })
  }

  function metal(at: number, level: number, pan: number) {
    burst(at, .18, level, pan, 6800)
    burst(at + .01, .52, level * .71, pan, 860)
    ring(at, .58, level, pan * .45, 208, 48)
    for (const hz of [218, 485, 938, 1645]) {
      ring(at + random() * .052, .2 + random() * .36, level * .24, pan, hz * 1.32, hz)
    }
  }

  // Front-end crush, folding panels and a shower of small glass fragments.
  metal(0, 1.05, -.17)
  metal(.094, .64, .54)
  for (let i = 0; i < 85; i++) {
    const t = random() ** 2
    const pan = random() * 2 - 1
    const at = .032 + t * .88
    const hz = 1500 + random() * 6100
    ring(at, .027 + random() * .115, .145 * (1 - t * .78), pan, hz, hz * .96)
    burst(at, .023, .14 * (1 - t * .78), pan, 11500)
  }

  // Ignition, pressure wave, then a broad wash of flames.
  burst(.548, .21, .96, 0, 5500)
  ring(.55, 1.08, 1.22, 0, 163, 32)
  ring(.574, .72, .52, 0, 218, 74)
  for (const side of [-1, 1]) {
    burst(.559, 1.24, .91, side * .7, 230)
    burst(.63, 2.48, .35, side, 640, 1.85)
    burst(.84, 2.28, .18, side, 112, 1.48)
  }

  // Body roll and grinding metal lead up to the roof striking the road.
  metal(.97, .31, -.72)
  metal(1.28, .24, .22)
  for (let i = 0; i < 28; i++) {
    const t = i / 28
    const start = 1.04 + .58 * t
    burst(start, .13, .09 + .18 * t, .6 - t, 2400)
    ring(start, .094, .06 + .09 * t, .6 - t, 890 - t * 325, 620 - t * 272)
  }
  metal(1.6, .91, -.33)
  metal(1.84, .39, .57)
  metal(2.035, .17, -.71)

  // Loose parts clatter to a stop as the fire crackles.
  for (let i = 0; i < 100; i++) {
    const t = random()
    const pan = random() * 2 - 1
    burst(.77 + 2.26 * t, .015 + random() * .08, .12 * (1 - t * .78), pan, 5800)
    if (t < .5) ring(1.63 + t * 1.78, .15, .12 * (1 - 1.9 * t), pan, 1750 * random() + 980, 580 + random() * 1200)
  }

  // Short, staggered reflections from the retaining walls.
  const delay = Math.round(.084 * rate)
  for (let i = 0; i < left.length; i++) {
    const fade = Math.min(1, (left.length - i) / (rate * .34))
    const echoL = i > delay ? right[i - delay] * .21 : 0
    const echoR = i > delay + 998 ? left[i - delay - 998] * .18 : 0
    left[i] = Math.tanh(left[i] + echoL) * fade
    right[i] = Math.tanh(right[i] + echoR) * fade
  }
  return { rate, left, right }
}
