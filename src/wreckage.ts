import * as T from 'three'
import { CARS, trafficAt, type Driver } from './game.ts'
import { heading, roadX } from './course.ts'
import { shadow } from './studio.ts'
import { createVehicle, type Vehicle } from './vehicles.ts'
import { Inferno } from './inferno.ts'

export const CUT = .21
export const CRASH_LENGTH = 3.35
const { sin, cos, PI, exp, abs, max, min } = Math
const { clamp, smoothstep } = T.MathUtils
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const point = (s: number, x: number, y: number) => v(roadX(s) + x, y, -s)
const gravity = 9.81

// Time starts almost stopped at contact, then accelerates through the landing.
// The first roof or wheel strike coincides with the second impact in the mix.
function motion(seconds: number) {
  const u = max(0, seconds - CUT)
  return u * (.61 + .26 * u)
}
const flight = motion(1.60)

function bounce(t: number, period: number, restitution: number) {
  while (t > period && period > .04) {
    t -= period
    period *= restitution
  }
  return max(0, gravity * .5 * t * (period - t))
}

// Uniquely generated wrecks let the front of the body permanently crumple
// without modifying the player's healthy car, the garage or the traffic pool.
function crush(car: Vehicle, side: number, energy: number) {
  for (const child of car.children) {
    if (!(child instanceof T.Mesh)) continue
    const g = child.geometry as T.BufferGeometry
    const positions = g.getAttribute('position')
    const colors = g.getAttribute('color')
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i)
      const force = energy * (.86 + side * x * .28) * smoothstep(-z, .38, 2.25)
      const crease = sin(11 * z + 3 * x) + .49 * sin(26 * x - 8 * z)
      const lip = smoothstep(y, .27, .65) * (.28 + .17 * crease)
      const roof = smoothstep(y, .96, 1.45) * smoothstep(-z, -1.1, .15)
      positions.setXYZ(i, x + force * (.12 * x - side * .09 + .055 * crease),
        y + force * (lip + .06 * crease) - energy * roof * (.19 + .05 * crease),
        z + force * (.88 + .09 * crease))
      if (colors && force > 0) {
        const scorch = clamp(1 - force * (1 + crease * .36), .05, 1)
        colors.setXYZ(i, scorch, scorch * .9, scorch * .87)
      }
    }
    g.computeVertexNormals()
    g.computeBoundingSphere()
  }

  // Visible chassis and exhaust when the car turns over.
  const dark = new T.MeshStandardMaterial({ color: 0x151721, roughness: .83 })
  const steel = new T.MeshStandardMaterial({ color: 0x55515a, roughness: .56, metalness: .56 })
  function plate(x: number, y: number, z: number, w: number, h: number, l: number, mat: T.Material) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, l), mat)
    mesh.position.set(x, y, z)
    car.add(mesh)
  }
  plate(0,.2,.24,1.6,.22,3,dark)
  for (const side of [-1, 1]) {
    plate(side * .55,.08,.29,.09,.08,2.82,steel)
    plate(side * .14,.08,.23,.086,.12,2.91,steel)
  }
  plate(0,.11,1.3,1.24,.16,.36,steel)
  for (const z of [-.92, -.74, -.56, -.38]) plate(0,.064,z,.91,.06,.085,steel)
}

class Wreck {
  readonly car: Vehicle
  readonly body = new T.Group()
  readonly shade = shadow()
  private height: number
  private hull: T.Vector3[] = []
  private initial: number
  private x: number
  private lateral: number
  private travel: number
  private hero: boolean
  private side: number
  private hit: 'vault' | 'barrel' | 'spin'

  constructor(index: number, s: number, x: number, side: number, energy: number, hero: boolean, offset: number) {
    this.initial = s
    this.x = x
    this.side = side
    this.hero = hero
    // A glancing blow whips the rear around. Hard central strikes pitch
    // over the nose while off-centre strikes induce a barrel roll.
    this.hit = offset > 1.27 || energy < .8 ? 'spin' : offset < .23 ? 'vault' : 'barrel'
    this.travel = (hero ? 11 : 13) * energy
    this.lateral = side * (hero ? 4.7 : -3.2) * energy
    this.car = createVehicle(index, 'race')
    this.height = index === 10 ? .97 : .65
    this.car.position.y = -this.height
    crush(this.car, side * (hero ? -1 : 1), energy)
    this.body.add(this.car)
    this.shade.material = this.shade.material.clone()
    // Support points for different pitch and roll angles on landing.
    for (const sign of [-1,1]) {
      for (const z of [-1.46, 1.64]) this.hull.push(v(sign * .92, -.61, z))
      for (const z of [-.27, .74]) this.hull.push(v(sign * .62, this.height - .04, z))
      this.hull.push(v(sign * .87, -.28, 2.06))
    }
  }

  position(seconds: number) {
    const t = motion(seconds)
    const ease = 1 - exp(-1.08 * t)
    const s = this.initial + this.travel * ease
    let x = this.x + this.lateral * ease
    if (abs(x) > 7) x = Math.sign(x) * (7 - (abs(x) - 7) * .58)
    const lift = this.hit === 'spin' ? .36 : this.hit === 'vault' ? 1.32 : 1
    const rise = this.hero ? lift * bounce(t, flight, .44) : bounce(t, .66, .44)
    return point(s, x, this.height + rise)
  }

  update(seconds: number) {
    const t = motion(seconds)
    const body = this.body
    body.position.copy(this.position(seconds))
    const arc = min(1, t / flight)
    const rebound = clamp((t - flight) / (flight * .44), 0, 1)
    const turn = this.hit === 'spin' ? 8.7 : this.hit === 'vault' ? 2.66 : 4.1
    const yaw = heading(-body.position.z) + (this.hero ? 0 : PI)
      + this.side * (this.hero ? turn : -3.5) * (1 - exp(-1.19 * t))
    let pitch = .22 * sin(7 * t) * exp(-1.6 * t)
    let roll = .38 * sin(t * 8) * exp(-1.7 * t)
    if (this.hero && this.hit === 'barrel') {
      pitch = -.82 * sin(PI * arc) + .33 * sin(PI * rebound)
      roll = -this.side * PI * (2 * arc + rebound)
    } else if (this.hero && this.hit === 'vault') {
      pitch = -2 * PI * arc - .28 * sin(PI * rebound)
      roll = this.side * (.38 * sin(PI * arc) + PI * rebound)
    } else if (this.hero) {
      roll = this.side * (1.16 * sin(PI * arc) - .4 * sin(PI * rebound))
    }
    body.rotation.set(pitch, yaw, roll, 'YXZ')
    const test = v()
    for (const p of this.hull) {
      body.position.y = max(body.position.y, .05 - test.copy(p).applyQuaternion(body.quaternion).y)
    }
    this.shade.position.set(body.position.x, .052, body.position.z)
    this.shade.rotation.y = yaw
    this.shade.material.opacity = 1 / (1 + (body.position.y - this.height) * .89)
    this.car.drive(this.travel * 2 * (1 - exp(-1.66 * t)), -this.side * .7, false)
  }

  dispose() {
    this.car.dispose()
    this.shade.material.dispose()
  }
}

// The same wreck can be sampled at different frame rates. Fragments use
// ballistic arcs with damped rebounds, then slide and settle on the tarmac.
class Debris extends T.Group {
  private fragments: T.InstancedMesh
  private pieces: { velocity: T.Vector3, angle: T.Vector3, size: T.Vector3, drag: number }[] = []
  private wheels: { part: T.Group, velocity: T.Vector3, initial: T.Vector3 }[] = []
  private origin: T.Vector3
  private dummy = new T.Object3D()
  constructor(origin: T.Vector3, hero: Vehicle, rival: Vehicle, paint: string, seed: number, side: number) {
    super()
    this.origin = origin
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    const material = new T.MeshStandardMaterial({ roughness: .29, metalness: .48, flatShading: true })
    const geo = new T.OctahedronGeometry(1)
    this.fragments = new T.InstancedMesh(geo, material, 125)
    this.fragments.position.z = origin.z
    this.fragments.frustumCulled = false
    this.add(this.fragments)
    for (let i = 0; i < this.fragments.count; i++) {
      const a = 2 * PI * random(), speed = 3 + 12 * random()
      const scale = i < 4 ? .61 : .045 + .2 * random() ** 3
      this.pieces.push({
        velocity: v(sin(a) * speed, 2.3 + random() * 9.5, cos(a) * speed - 5),
        angle: v(random() - .5, random() - .5, random() - .5).multiplyScalar(45),
        size: v(scale, .02 + scale * .08, scale * (.24 + .75 * random())), drag: .66 + random() * 1.8,
      })
      const color = [paint, '#191721', '#7997b5', '#d8efff', '#43414c'][i % 5]
      this.fragments.setColorAt(i, new T.Color(color))
    }
    for (const [index, model] of [hero, rival].entries()) {
      const part = model.wheels.find(w => w.position.z < 0 && Math.sign(w.position.x) === -side)!
      const clone = part.clone()
      part.visible = false
      const sign = index === 0 ? side : -side
      this.add(clone)
      this.wheels.push({
        part: clone, initial: origin.clone().add(v(-.8 * sign, -.22, index ? -.53 : .53)),
        velocity: v(sign * (5 + random() * 3), 5.5 + 3 * random(), index ? -10 : -3),
      })
    }
  }

  update(seconds: number) {
    const t = motion(seconds)
    const m = this.dummy
    this.pieces.forEach(({ velocity, angle, size, drag }, i) => {
      const ease = (1 - exp(-t * drag)) / drag
      const period = velocity.y * 2 / gravity
      m.position.copy(this.origin).addScaledVector(velocity, ease)
      m.position.z -= this.fragments.position.z
      m.position.y = .066 + bounce(t, period, .36) + this.origin.y * max(0, 1 - t / period)
      m.rotation.set(angle.x * ease, angle.y * ease, angle.z * ease)
      m.scale.copy(size)
      m.updateMatrix()
      this.fragments.setMatrixAt(i, m.matrix)
    })
    this.fragments.instanceMatrix.needsUpdate = true
    for (const { part, velocity, initial } of this.wheels) {
      const ease = (1 - exp(-.65 * t)) / .65
      part.position.copy(initial).addScaledVector(velocity, ease)
      part.position.y = .37 + bounce(t, velocity.y * 2 / gravity, .55)
      part.rotation.set(ease * 31, ease * 6, ease * 4)
    }
  }

  dispose() {
    this.fragments.geometry.dispose()
    ;(this.fragments.material as T.Material).dispose()
    this.fragments.dispose()
  }
}

export class Wreckage extends T.Group {
  private player: Wreck
  private other: Wreck
  private debris: Debris
  private light = new T.PointLight(0xff7a24, 0, 14, 1.65)
  private fx: Inferno
  private side: number
  private origin: T.Vector3
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(driver: Driver, seed: number, fx: Inferno) {
    super()
    this.fx = fx
    const s = driver.distance
    const cars = trafficAt(driver.elapsed, s - 7, s + 7, seed)
    const other = cars.find(c => abs(c.x - driver.x) < 1.76) ?? cars[0]
    const ox = other?.x ?? driver.x
    const os = other?.distance ?? s + 3.9
    this.origin = point((s + os) / 2, .5 * (driver.x + ox), .65)
    this.side = driver.x > 0 ? -1 : 1
    const kick = abs(driver.x) < 4.5 && abs(driver.x - ox) > .25 ? Math.sign(driver.x - ox) : this.side
    const energy = .62 + .48 * min(driver.speed / 93, 1)
    const offset = abs(driver.x - ox)
    this.player = new Wreck(driver.car, s, driver.x, kick, energy, true, offset)
    this.other = new Wreck(other?.car ?? 0, os, ox, kick, energy, false, offset)
    this.debris = new Debris(this.origin, this.player.car, this.other.car, CARS[driver.car].color, seed, kick)
    this.add(this.player.body, this.player.shade, this.other.body, this.other.shade, this.debris, fx, this.light)
    const velocity = v(kick * 4.7, flight * gravity / 2, -11).multiplyScalar(energy)
    fx.ignite(this.origin.clone(), velocity, seed, seconds => this.player.position(seconds))
  }

  update(seconds: number, camera: T.PerspectiveCamera) {
    this.player.update(seconds)
    this.other.update(seconds)
    this.debris.update(seconds)
    const hero = this.player.body.position
    const orbit = smoothstep(seconds, CUT, 3.3)
    const follow = smoothstep(seconds, .22, 1.45)
    const target = this.origin.clone().lerp(hero, .47 + .53 * follow)
    target.y = max(1.05, hero.y - .18)
    const azimuth = .65 + .75 * sin(orbit * PI) - .23 * orbit
    const radius = 7 + .84 * sin(orbit * PI) + 2.2 * orbit
    const shake = this.reduced ? 0 : .16 * exp(-5 * (seconds - CUT)) + .13 * exp(-9 * abs(seconds - 1.6))
    camera.position.copy(target)
    camera.position.z += radius * cos(azimuth)
    camera.position.x += radius * sin(azimuth) * this.side
    const centre = roadX(-camera.position.z)
    camera.position.x = clamp(camera.position.x, centre - 7.6, centre + 7.6)
    // When a barrier limits the sideways dolly, back up along the road
    // instead of cutting through the wreck on the near side.
    const sideGap = camera.position.x - target.x
    camera.position.z = target.z + Math.sqrt(max(0, radius ** 2 - sideGap ** 2))
    camera.position.y = 1.15 + 2.4 * orbit + shake * sin(seconds * 83)
    camera.fov = 49 + 8 * sin(orbit * PI) + max(0, 1.4 - camera.aspect) * 35
    camera.updateProjectionMatrix()
    camera.lookAt(target)
    camera.rotateZ(shake * sin(67 * seconds) * .33 + (this.reduced ? 0 : .067 * sin(5 * orbit) * this.side))
    this.light.position.copy(this.origin).lerp(hero, follow)
    this.light.position.y += 1.35
    this.light.intensity = (55 + 100 * exp(-((seconds - .55) ** 2) * 6)) * (1 + .15 * sin(seconds * 33))
    this.fx.update(seconds, camera, hero.clone())
  }

  dispose() {
    this.remove(this.fx)
    this.player.dispose()
    this.other.dispose()
    this.debris.dispose()
  }
}
