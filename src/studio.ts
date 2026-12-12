import * as T from 'three'
import { createVehicle, type Vehicle } from './vehicles.ts'

// Strips of sky, cliffs, sun and bright cloud banks reflected in the paint.
// Using a small HDR panorama keeps the light continuous as the car turns.
function coastalLight(renderer: T.WebGLRenderer) {
  const w = 512, h = w / 2
  const pixels = new Float32Array(w * h * 4)
  const colors = [0x29263c, 0x3d3542, 0x151123, 0xffaf74, 0xffdfca, 0x829fcf, 0x45578a]
    .map(c => new T.Color(c))
  const heights = [0, .45, .505, .53, .57, .73, 1]
  for (let i = 0; i < w * h; i++) {
    const u = (i % w) / w, v = Math.floor(i / w) / h
    const y = v - .022 * Math.cos(19 * u) * Math.sin(7 * u) - .008 * Math.sin(82 * u)
    let k = 1
    while (k < heights.length - 1 && heights[k] < y) k++
    const c = colors[k - 1].clone().lerp(colors[k], T.MathUtils.smoothstep(y, heights[k - 1], heights[k]))
    c.multiplyScalar(1.5)
    if (v > .595 && v < .629 && u > .16 && u < .49) c.setRGB(4, 4.2, 5)
    if (v > .68 && v < .72 && u > .65 && u < .95) c.setRGB(4, 3, 2.5)
    if ((u - .85) ** 2 + (v - .56) ** 2 < .0004) c.setRGB(22, 14, 6)
    pixels.set([c.r, c.g, c.b, 1], i * 4)
  }
  const map = new T.DataTexture(pixels, w, h, T.RGBAFormat, T.FloatType)
  map.mapping = T.EquirectangularReflectionMapping
  map.needsUpdate = true
  const generator = new T.PMREMGenerator(renderer)
  const env = generator.fromEquirectangular(map)
  map.dispose()
  generator.dispose()
  return env.texture
}

export function lightScene(scene: T.Scene, environment: T.Texture) {
  scene.environment = environment
  scene.environmentIntensity = .85
  const sun = new T.DirectionalLight(0xffd39e, 2.15)
  sun.position.set(3, 3, 2)
  const soft = new T.DirectionalLight(0xffede5, 1.45)
  soft.position.set(-4, 6, -4)
  scene.add(sun, soft, new T.HemisphereLight(0xfffaff, 0xffc3df, .6))
}

function contactMap() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  for (const [spread, blur, alpha] of [[-2, 25, .74], [2, 12, .95], [15, 5, .92]]) {
    ctx.fillStyle = `rgba(5,3,13,${alpha})`
    ctx.filter = `blur(${blur}px)`
    ctx.fillRect(49 + spread, 63 + spread, 158 - spread * 2, 386 - spread * 2)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

const shadowSurface = new T.PlaneGeometry(3.32, 5.95).rotateX(-Math.PI / 2)
const shadowPaint = new T.MeshBasicMaterial({
  map: contactMap(), transparent: true, depthWrite: false, toneMapped: false,
})
export function shadow() {
  const mesh = new T.Mesh(shadowSurface, shadowPaint)
  mesh.position.y = .025
  mesh.renderOrder = -2
  return mesh
}

export class Studio {
  renderer: T.WebGLRenderer
  environment: T.Texture
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(27, 1, .1, 35)
  pivot = new T.Group()
  car?: Vehicle
  index = -1
  angle = 0
  targetAngle = 0
  private width = 0
  private height = 0
  private transition = 0
  private dirty = true
  private thumbnails: HTMLCanvasElement[] = []

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = T.NeutralToneMapping
    this.environment = coastalLight(this.renderer)
    lightScene(this.scene, this.environment)
    this.scene.add(this.pivot)
    this.pivot.add(shadow())
    this.resize()
  }

  resize(racing = false) {
    this.width = innerWidth
    this.height = innerHeight
    const maxPixels = racing ? 2_000_000 : 3_600_000
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(maxPixels / (this.width * this.height))))
    this.renderer.setSize(this.width, this.height, false)
    this.dirty = true
  }

  select(index: number) {
    if (index === this.index) return
    if (this.car) {
      this.pivot.remove(this.car)
      this.car.dispose()
      this.transition = 1
    }
    this.angle = this.targetAngle = 0
    this.index = index
    this.car = createVehicle(index)
    this.pivot.add(this.car)
    this.dirty = true
  }

  queuePreviews(elements: HTMLCanvasElement[]) {
    this.thumbnails = elements
  }

  // Render one preview between frames. The ten thumbnails use the exact
  // same lighting and meshes as the garage without ten extra GL contexts.
  private preview() {
    const canvas = this.thumbnails.shift()!
    const car = createVehicle(Number(canvas.dataset.index), 'race')
    this.pivot.visible = false
    this.scene.add(car)
    const camera = new T.OrthographicCamera(-2.78, 2.78, 1.21, -1.21, .1, 30)
    camera.position.set(-8, 2.33, -4)
    camera.lookAt(0, .66, 0)
    const r = this.renderer
    const ratio = r.getPixelRatio()
    r.setViewport(0, 0, canvas.width / ratio, canvas.height / ratio)
    r.render(this.scene, camera)
    canvas.getContext('2d')!.drawImage(r.domElement, 0, r.domElement.height - canvas.height,
      canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    r.setViewport(0, 0, this.width, this.height)
    this.scene.remove(car)
    car.dispose()
    this.pivot.visible = true
    this.dirty = true
  }

  render(dt: number) {
    if (this.thumbnails.length && !this.transition) this.preview()
    if (!this.dirty && !this.transition && this.angle === this.targetAngle) return
    const w = this.width, h = this.height
    const narrow = w / h <= 1.05
    this.angle = T.MathUtils.damp(this.angle, this.targetAngle, 18, dt)
    if (Math.abs(this.angle - this.targetAngle) < .001) this.angle = this.targetAngle
    this.transition = Math.max(0, this.transition - dt * 4)
    this.pivot.rotation.y = this.angle - this.transition ** 2 * .18
    const width = narrow ? Math.min(.91 * w, .63 * h) : Math.min(.579 * w, 1.055 * h)
    const x = narrow ? .525 * w : .665 * w
    const y = narrow ? .296 * h : .448 * h
    const camera = this.camera
    camera.aspect = w / h
    camera.position.set(-6.35, 2.32, -5.78)
    camera.lookAt(0, .68, 0)
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan(4.85 * h / width / (2 * 8.6)))
    camera.setViewOffset(w, h, w * .5 - x - width * this.transition ** 3 * .09, h * .5 - y, w, h)
    camera.updateProjectionMatrix()
    this.renderer.render(this.scene, camera)
    this.dirty = false
  }
}
