import * as T from 'three'
import { heading, roadX } from './course.ts'

type Path = (seconds: number) => T.Vector3
type Particle = {
  born: number, life: number, start: T.Vector3, velocity: T.Vector3,
  size: number, heat: number, variation: number
}

const { sin, cos, exp, min, max } = Math
const { smoothstep } = T.MathUtils

// One tileable field. Each billow samples it at several scales, with a
// time-varying warp, so the illuminated edges roll up into the smoke.
function turbulence() {
  const size = 256
  const data = new Uint8Array(size * size)
  let seed = 7919
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  const map = new T.DataTexture(data, size, size, T.RedFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}

// Use view-space quads instead of gl_PointSize, which is capped on a
// number of GPUs and clips large fireballs as their centres go offscreen.
function batch(capacity: number, vertexShader: string, fragmentShader: string, additive: boolean) {
  const plane = new T.PlaneGeometry(2, 2)
  const geometry = new T.InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.attributes.position)
  const a = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage)
  const b = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('a', a)
  geometry.setAttribute('b', b)
  const material = new T.ShaderMaterial({
    vertexShader: 'attribute vec4 a, b;\n' + vertexShader, fragmentShader,
    transparent: true, depthWrite: false, toneMapped: false,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  geometry.instanceCount = 0
  return { mesh, a, b, commit(n: number) {
    geometry.instanceCount = n
    a.needsUpdate = b.needsUpdate = true
  } }
}

const cloudVertex = /* glsl */`
  varying vec2 p;
  varying vec4 params;
  varying float height;
  void main() {
    p = position.xy;
    params = b;
    vec4 centre = modelViewMatrix * vec4(a.xyz, 1.);
    vec2 offset = p * a.w * vec2(1., 1.14);
    height = a.y + dot(viewMatrix[1].xy, offset);
    centre.xy += offset;
    gl_Position = projectionMatrix * centre;
  }
`

const cloudFragment = /* glsl */`
  uniform sampler2D field;
  varying vec2 p;
  varying vec4 params;
  varying float height;
  float noiseAt(vec2 uv) { return texture2D(field, uv / 256.).r - .5; }
  void main() {
    float age = params.x, heat = params.y, phase = params.z;
    vec2 q = p * 2.5 + vec2(phase * 59., 73. * phase - age * 1.2);
    q += vec2(noiseAt(q + age), noiseAt(q - age)) * .84;
    float curl = noiseAt(q) + .55 * noiseAt(2.13*q + age)
               + .29 * noiseAt(4.24*q - age*2.) + .16 * noiseAt(9.2*q);
    float detail = noiseAt(q*19.3 + age) * .1;
    float density = .75 - dot(p,p) + curl * .61 + detail;
    if (density < -.12) discard;
    float opacity = smoothstep(-.12, .34, density) * params.w * smoothstep(0., .28, height);
    float illumination = clamp(.53 + p.y*.42 + p.x*.18 + curl*.52, 0., 1.);
    vec3 soot = mix(vec3(.009,.006,.012), vec3(.125,.088,.084), illumination*illumination);
    float fire = heat + .53*curl + detail - .33*dot(p,p) - .22*p.y;
    fire *= smoothstep(-.1,.21,heat);
    vec3 col = mix(soot, vec3(.82,.031,.001), smoothstep(.12,.46,fire));
    col = mix(col, vec3(1.,.225,.002), smoothstep(.43,.73,fire));
    col = mix(col, vec3(1.,.82,.075), smoothstep(.69,1.04,fire));
    col = mix(col, vec3(1.,1.,.77), smoothstep(1.01,1.36,fire));
    gl_FragColor = vec4(col, opacity);
    #include <colorspace_fragment>
  }
`

const sparkVertex = /* glsl */`
  varying vec2 p;
  varying float intensity;
  void main() {
    p = position.xy;
    intensity = b.w;
    vec4 tail = modelViewMatrix * vec4(a.xyz, 1.);
    vec4 head = modelViewMatrix * vec4(b.xyz, 1.);
    vec2 dir = normalize(head.xy-tail.xy + vec2(.0001));
    float width = max(a.w, -.0017*head.z);
    vec4 centre = mix(tail, head, .5 + .5*p.x);
    centre.xy += (dir*p.x + vec2(-dir.y,dir.x)*p.y)*width;
    gl_Position = projectionMatrix * centre;
  }
`
const sparkFragment = /* glsl */`
  varying vec2 p;
  varying float intensity;
  void main() {
    float roundTip = length(vec2(max(0., 8.*(p.x-.89)), p.y));
    float alpha = max(0.,1.-roundTip) * smoothstep(-1.,.7,p.x) * intensity;
    vec3 color = mix(vec3(1.,.15,.003),vec3(1.,.93,.48),alpha*alpha);
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`

// The road uses unlit asphalt. Project the two pools of orange light onto
// its surface and trim them to the carriageway where it meets the sea.
const spillVertex = /* glsl */`
  varying vec2 p;
  varying float edge, strength;
  void main() {
    p = position.xy;
    vec2 offset = p * a.w;
    edge = b.y + offset.x - offset.y * b.z;
    strength = b.x;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(a.xyz + vec3(offset.x, 0., offset.y), 1.);
  }
`
const spillFragment = /* glsl */`
  varying vec2 p;
  varying float edge, strength;
  void main() {
    float glow = pow(max(0.,1.-dot(p,p)),3.) * strength;
    glow *= 1.-smoothstep(7.92,8.58,abs(edge));
    gl_FragColor = vec4(1.,.144,.009,glow);
    #include <colorspace_fragment>
  }
`

// Closed-form ballistic arcs with a damped rebound. The tail of each streak
// uses the same function as the head, even on a dropped frame.
function ballistic(s: Particle, age: number, out: T.Vector3) {
  let h = s.start.y, speed = s.velocity.y
  const gravity = 15, travel = (1 - exp(-1.8 * age)) / 1.8
  for (let i = 0; i < 3; i++) {
    const landingSpeed = Math.sqrt(speed * speed + 2 * gravity * h)
    const landing = (speed + landingSpeed) / gravity
    if (age <= landing) break
    age -= landing
    h = 0
    speed = .38 * landingSpeed
  }
  return out.set(s.start.x + travel * s.velocity.x,
    max(.035, h + age * (speed - gravity * age / 2)),
    s.start.z + travel * s.velocity.z)
}

export class Inferno extends T.Group {
  private field = turbulence()
  private clouds = batch(160, cloudVertex, cloudFragment, false)
  private streaks = batch(640, sparkVertex, sparkFragment, true)
  private pools = batch(2, spillVertex, spillFragment, true)
  private origin = new T.Vector3()
  private smoke: (Particle & { centre: T.Vector3, depth: number })[] = []
  private sparks: Particle[] = []
  private head = new T.Vector3()
  private tail = new T.Vector3()

  constructor() {
    super()
    this.pools.mesh.material.side = T.DoubleSide
    this.pools.mesh.material.forceSinglePass = true
    this.pools.mesh.renderOrder = -1
    this.clouds.mesh.material.uniforms.field = { value: this.field }
    this.clouds.mesh.renderOrder = 4
    this.streaks.mesh.renderOrder = 5
    this.add(this.pools.mesh, this.clouds.mesh, this.streaks.mesh)
    this.visible = false
  }

  ignite(position: T.Vector3, velocity: T.Vector3, seed: number, sampler?: Path) {
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    this.origin.copy(position)
    // Keep the instance buffers close to zero even far down the highway.
    this.position.z = position.z
    const wreck = sampler ?? ((t: number) => this.origin.clone().addScaledVector(velocity, t * .5))
    this.visible = true
    this.smoke.length = this.sparks.length = 0
    this.clouds.commit(0)
    this.streaks.commit(0)
    this.pools.commit(0)
    const cloud = (born: number, life: number, start: T.Vector3, drift: T.Vector3, size: number, heat: number) =>
      this.smoke.push({ born, life, start, velocity: drift, size, heat, variation: random(),
        centre: new T.Vector3(), depth: 0 })
    // An irregular crown of fast petrol flame followed by slower, heavier soot.
    for (let i = 0; i < 33; i++) {
      const a = i * 2.4, impulse = random() * 3.8
      const drift = new T.Vector3(sin(a) * impulse, 1.7 + random() * 2.4, cos(a) * impulse)
      cloud(.035 + random() * .26, 1.9 + random() * 1.55, this.origin, drift, 1.15 + random() * 1.25, .83 + random() * .55)
    }
    for (let i = 0; i < 17; i++) {
      const drift = new T.Vector3(random() - .5, .6 + random() * 1.3, random() - .5)
      cloud(.05 + random() * .6, .8 + random() * .6, this.origin, drift, .65 + random() * 1.15, 1.55)
    }
    // Sample at the time each puff is shed. No fixed-frame assumption and
    // no accumulating a history of rendered positions just to replay a crash.
    for (let i = 0; i < 85; i++) {
      const born = .15 + i * .04
      const start = wreck(born).clone()
      start.x += (random() - .5) * 1.3
      start.z += (random() - .5) * 2
      const drift = new T.Vector3(random() - .35, 1.2 + random() * 1.45, random() - .6)
      const flame = i % 3 !== 0
      cloud(born, flame ? .6 + random() * .5 : 1.8 + random(), start, drift,
        flame ? .53 + random() * .6 : 1 + random() * .55, flame ? .95 + random() * .46 : .55)
    }
    for (let i = 0; i < 575; i++) {
      const blast = i < 255
      const hit = i >= 255 && i < 405
      const born = blast ? random() ** 2 * .37 : hit ? 1.52 + random() * .29 : random() * 3.18
      const start = blast ? this.origin : wreck(born).clone()
      const angle = random() * 2 * Math.PI
      const speed = (blast ? 26 : 16) * (.22 + random() * .78)
      const drift = new T.Vector3(cos(angle) * speed, random() * (blast ? 13 : 7) - 2, sin(angle) * speed)
      if (hit) {
        // Keep the sparks from the secondary impact close to the asphalt,
        // with the first shower flaring out from beneath the chassis.
        start.y = .13
        drift.x *= 1.6
        drift.z *= 1.6
        drift.y = .35 + Math.abs(drift.y) * .43
      }
      if (!blast) drift.addScaledVector(velocity, .31)
      this.sparks.push({ born, start, velocity: drift, size: .012 + random() ** 3 * .049,
        life: .42 + random() * 1.18, heat: .7 + random() * .45, variation: random() })
    }
  }

  private spill(index: number, pos: T.Vector3, size: number, strength: number) {
    this.pools.a.setXYZW(index, pos.x, .068, pos.z - this.position.z, size)
    this.pools.b.setXYZW(index, strength, pos.x - roadX(-pos.z), Math.tan(heading(-pos.z)), 0)
  }

  update(seconds: number, camera: T.Camera, carPosition?: T.Vector3) {
    const { clouds, streaks, head, tail } = this
    const flicker = .91 + .058 * sin(seconds * 33) + .032 * cos(seconds * 56)
    const burst = smoothstep(seconds, .06, .39) * (1 - smoothstep(seconds, .69, 1.47))
    this.spill(0, this.origin, 6.1, .86 * flicker * burst)
    if (carPosition) {
      this.spill(1, carPosition, 4.15, .53 * flicker / max(1, carPosition.y))
    }
    this.pools.commit(carPosition ? 2 : 1)
    const distance = camera.position.distanceToSquared(this.origin)
    let count = 0
    for (const c of this.smoke) {
      const t = seconds - c.born
      if (t < 0 || t >= c.life) {
        c.depth = -1
        continue
      }
      const drift = .77 * (1 - exp(-2.7 * t))
      c.centre.copy(c.start).addScaledVector(c.velocity, drift)
      c.centre.y += (.16 + .58 * t) * t
      c.centre.x += .4 * t + .21 * sin(3 * t + c.variation * 8)
      // Let the near lobe roll outward below the car as the wreck lifts.
      if (c.start === this.origin) {
        const front = smoothstep(distance - c.centre.distanceToSquared(camera.position), 0, 20)
        c.centre.y -= front * burst * .72
      }
      c.depth = c.centre.distanceToSquared(camera.position)
    }
    this.smoke.sort((a,b) => b.depth - a.depth)
    for (const c of this.smoke) {
      if (c.depth < 0) break
      const t = seconds - c.born, age = t / c.life
      const size = c.size * (1 - exp(-t * 9)) * (.76 + age * .72)
      const heat = c.heat * (1 - smoothstep(t, .28, min(c.life, 1.38)))
      const opacity = (1 - smoothstep(age, .42, 1)) * smoothstep(t, 0, .105)
      clouds.a.setXYZW(count, c.centre.x, c.centre.y, c.centre.z - this.position.z, size)
      clouds.b.setXYZW(count++, t, heat, c.variation, opacity)
    }
    clouds.commit(count)
    count = 0
    for (const s of this.sparks) {
      const t = seconds - s.born
      if (t < 0 || t > s.life) continue
      ballistic(s, t, head)
      ballistic(s, max(0, t - .019 - .064 * s.variation), tail)
      const intensity = s.heat * (1 - smoothstep(t / s.life, .25, 1))
      streaks.a.setXYZW(count, tail.x, tail.y, tail.z - this.position.z, s.size)
      streaks.b.setXYZW(count++, head.x, head.y, head.z - this.position.z, intensity)
    }
    streaks.commit(count)
  }

  dispose() {
    this.field.dispose()
    for (const { mesh } of [this.clouds, this.streaks, this.pools]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}
