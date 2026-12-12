import * as T from 'three'
import { trafficAt, rampX, type Driver } from './game.ts'
import { Course, heading, roadX } from './course.ts'
import { lightScene, shadow, type Studio } from './studio.ts'
import { createVehicle, type Vehicle } from './vehicles.ts'
import { Cockpit } from './cockpit.ts'
import { Inferno } from './inferno.ts'
import { Wreckage } from './wreckage.ts'

const boost = (d: Driver) => d.active > 0 && [0,3,6,8].includes(d.car)

function place(model: T.Object3D, d: Driver) {
  const s = d.distance
  const yaw = heading(s) - Math.atan((rampX(s + 2) - rampX(s - 2)) / 4)
  model.position.set(roadX(s) + d.x, .025, -s)
  model.rotation.set(0, yaw - d.steer * .125, -d.steer * .023, 'YXZ')
}

function transparency(model: Vehicle, opacity: number) {
  model.traverse(child => {
    if (child instanceof T.Mesh && child.material !== shadowMaterial) {
      const m = child.material as T.Material
      if (m.transparent !== (opacity < 1)) {
        m.transparent = opacity < 1
        m.depthWrite = opacity === 1
        m.needsUpdate = true
      }
      m.opacity = opacity
    }
  })
}

const shadowMaterial = shadow().material

function lightFlare() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(48,48,0,48,48,48)
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(.12, '#fffde7ee')
  gradient.addColorStop(.24, '#ffebbf77')
  gradient.addColorStop(.51, '#ffc78330')
  gradient.addColorStop(1, '#ff8a3600')
  ctx.fillStyle = gradient
  ctx.fillRect(0,0,96,96)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return new T.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending })
}
const flare = lightFlare()

function oncomingCar(index: number) {
  const car = createVehicle(index, 'traffic')
  const bounds = new T.Box3().setFromObject(car)
  const lights = [-1, 1].map(sign => {
    const light = new T.Sprite(flare)
    light.position.set(sign * .66, index === 10 ? .78 : .55, bounds.min.z - .05)
    return light
  })
  car.add(shadow(), ...lights)
  return { car, lights }
}

function tag(name: string) {
  const c = document.createElement('canvas')
  c.width = 384
  c.height = 80
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#161925e8'
  ctx.fillRect(0, 0, 384, 80)
  ctx.font = '700 46px Barlow, sans-serif'
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.fillText(name, 192, 56, 344)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, toneMapped: false }))
  sprite.position.y = 2.23
  return sprite
}

export interface Rival { name: string, id: string, state: Driver }

const views = ['cockpit', 'chase', 'bonnet'] as const

function reflectedSky() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const sky = ctx.createLinearGradient(0,0,0,128)
  sky.addColorStop(0, '#656291')
  sky.addColorStop(.35, '#ff9066')
  sky.addColorStop(.51, '#ffd08d')
  sky.addColorStop(1, '#38354e')
  ctx.fillStyle = sky
  ctx.fillRect(0,0,512,128)
  for (let x = 0; x < 512; x++) {
    ctx.fillStyle = '#735470'
    ctx.fillRect(x, 44 + 6 * Math.sin(x / 25) + 3 * Math.cos(x / 8), 1, 90)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

export class Race {
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(60, 1, .09, 620)
  course = new Course()
  view: typeof views[number] = 'cockpit'
  private cockpit?: Cockpit
  private mirror = new T.WebGLRenderTarget(512, 128)
  private rear = new T.PerspectiveCamera(32, 4, .25, 165)
  private sky = reflectedSky()
  private mirrorAge = 1
  private fire = new Inferno()
  private wreck?: Wreckage
  private environment: T.Texture
  private player?: Vehicle
  private carIndex = -1
  private traffic = new Map<number, ReturnType<typeof oncomingCar>[]>()
  private rivals = new Map<string, { model: Vehicle, label: T.Sprite, index: number }>()
  private cameraX = 0
  private speedEffect = 0
  private renderer: T.WebGLRenderer

  constructor(studio: Studio) {
    this.renderer = studio.renderer
    this.environment = studio.environment
    this.mirror.texture.repeat.x = -1
    this.mirror.texture.offset.x = 1
    lightScene(this.scene, studio.environment)
    this.scene.fog = new T.Fog(0xf2a18e, 55, 490)
    this.scene.add(this.course.group)
  }

  reset(d: Driver) {
    this.clearWreck()
    this.mirrorAge = 1
    this.cameraX = d.x
    this.speedEffect = 0
    for (const { model, label } of this.rivals.values()) {
      model.remove(label)
      label.material.map?.dispose()
      label.material.dispose()
      this.removeVehicle(model)
    }
    this.rivals.clear()
    this.select(d.car)
  }

  cycleView() {
    this.view = views[(views.indexOf(this.view) + 1) % views.length]
    this.mirrorAge = 1
  }

  clearWreck() {
    if (!this.wreck) return
    this.scene.remove(this.wreck)
    this.wreck.dispose()
    this.wreck = undefined
  }

  renderWreck(d: Driver, seed: number, seconds: number) {
    if (!this.wreck) {
      this.wreck = new Wreckage(d, seed, this.fire)
      this.scene.add(this.wreck)
      if (this.player) this.player.visible = false
      this.rivals.forEach(({model}) => model.visible = false)
      this.traffic.forEach(group => group.forEach(({car}) => car.visible = false))
    }
    this.camera.aspect = innerWidth / innerHeight
    this.wreck.update(seconds, this.camera)
    this.renderer.render(this.scene, this.camera)
  }

  private removeVehicle(model: Vehicle) {
    for (const child of [...model.children]) {
      if (child instanceof T.Mesh && child.material === shadowMaterial) model.remove(child)
    }
    this.scene.remove(model)
    model.dispose()
  }

  private select(i: number) {
    if (i === this.carIndex) return
    if (this.player) this.removeVehicle(this.player)
    this.cockpit?.dispose()
    this.cockpit = undefined
    this.player = createVehicle(i, 'race')
    this.player.add(shadow())
    this.carIndex = i
    this.scene.add(this.player)
  }

  private oncoming(d: Driver, seed: number) {
    this.traffic.forEach(group => group.forEach(({car}) => car.visible = false))
    const behind = this.view === 'cockpit' ? 155 : 10
    for (const t of trafficAt(d.elapsed, d.distance - behind, d.distance + 490, seed)) {
      const group = this.traffic.get(t.car) ?? []
      let instance = group.find(m => !m.car.visible)
      if (!instance) {
        instance = oncomingCar(t.car)
        this.scene.add(instance.car)
        group.push(instance)
        this.traffic.set(t.car, group)
      }
      const { car, lights } = instance
      const size = Math.min(2.8, .86 + Math.max(0, t.distance - d.distance) * .014)
      for (const light of lights) light.scale.set(size * 1.45, size, 1)
      car.visible = true
      car.position.set(roadX(t.distance) + t.x, .02, -t.distance)
      car.rotation.y = Math.PI + heading(t.distance)
    }
  }

  private opponents(d: Driver, others: Rival[]) {
    this.rivals.forEach(({model}) => model.visible = false)
    for (const {id, name, state} of others) {
      const gap = state.distance - d.distance
      if (gap < -155 || gap > 200 || state.status !== 'racing') continue
      if (Math.abs(gap) < 4.7 && Math.abs(state.x - d.x) < 1.9) continue
      let rival = this.rivals.get(id)
      if (!rival) {
        const model = createVehicle(state.car, 'race')
        const label = tag(name)
        transparency(model, .42)
        model.add(label)
        this.scene.add(model)
        rival = { model, label, index: state.car }
        this.rivals.set(id, rival)
      }
      rival.model.visible = true
      place(rival.model, state)
      rival.model.drive(state.distance, state.steer, false, boost(state))
      rival.label.visible = gap >= 0
      rival.label.scale.set(2.4, .5, 1).multiplyScalar(Math.max(1, gap / 32))
    }
  }

  private interior(d: Driver, dt: number, brake: boolean) {
    const { camera, renderer, scene, rear } = this
    const cockpit = this.cockpit ??= new Cockpit(d.car, this.environment, this.mirror.texture)
    const speed = Math.min(1, d.speed / 100)
    const s = d.distance
    // Sit in the right seat and look along the centre of the car's path.
    const seat = .36
    const eyeX = d.x + seat + (this.cameraX - d.x) * .18
    const xAt = (z: number) => roadX(z) + eyeX + rampX(z) - rampX(s)
    const aim = s + 22
    const height = 1.24 + speed * .004 * Math.sin(s * .68)
    camera.position.set(xAt(s), height, -s)
    camera.fov = 57 + 6 * speed + 8 * this.speedEffect + 20 * Math.max(0, 1.32 - camera.aspect)
    camera.updateProjectionMatrix()
    camera.lookAt(xAt(aim) - seat + d.steer * .65, height - 2.7, -aim)
    camera.rotateZ(-d.steer * .018)
    this.mirrorAge += dt
    if (this.mirrorAge >= 1 / 24) {
      rear.position.set(xAt(s) - seat, 1.35, -s)
      rear.lookAt(xAt(s - 25) - seat, -.12, 25 - s)
      scene.background = this.sky
      renderer.setRenderTarget(this.mirror)
      renderer.render(scene, rear)
      renderer.setRenderTarget(null)
      scene.background = null
      this.mirrorAge = 0
    }
    renderer.render(scene, camera)
    // A second frustum preserves the dashboard proportions as speed and
    // boost widen the forward field of view.
    cockpit.update(d, dt, camera.aspect, brake)
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.render(cockpit.scene, cockpit.camera)
    renderer.autoClear = true
  }

  render(d: Driver, seed: number, dt: number, brake: boolean, others: Rival[]) {
    this.select(d.car)
    this.course.update(d.distance)
    this.oncoming(d, seed)
    this.opponents(d, others)
    const car = this.player!
    const camera = this.camera
    const s = d.distance
    const speed = Math.min(d.speed / 100, 1)
    this.speedEffect = T.MathUtils.damp(this.speedEffect, boost(d) ? 1 : 0, 8, dt)
    this.cameraX = T.MathUtils.damp(this.cameraX, d.x, 14, dt)
    camera.aspect = innerWidth / innerHeight
    car.visible = this.view !== 'cockpit'
    if (!car.visible) return this.interior(d, dt, brake)
    place(car, d)
    car.drive(d.distance, d.steer, brake, boost(d))
    transparency(car, d.car === 4 && d.active > 0 ? .34 : 1)
    const hood = this.view === 'bonnet'
    const tight = Math.max(0, 1.35 - camera.aspect)
    const distance = hood ? -1.05 : 6.5 + speed * .55 + tight * 2
    const height = hood ? 1.44 : 2.94 + tight * .55
    const back = s - distance
    const cx = (hood ? d.x : this.cameraX) + roadX(back) + rampX(back) - rampX(s)
    camera.position.set(cx, height, -back)
    camera.fov = (hood ? 67 : 55) + 10 * speed + 9 * this.speedEffect + tight * 17
    camera.updateProjectionMatrix()
    const aim = s + 18
    camera.lookAt(roadX(aim) + d.x + rampX(aim) - rampX(s) + d.steer * .7,
      height - (hood ? 1.1 : 4.2), -aim)
    camera.rotateZ(-.018 * d.steer)
    this.renderer.render(this.scene, camera)
  }
}
