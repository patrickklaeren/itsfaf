import * as T from 'three'
import { rampX } from './game.ts'

const { sin, cos, PI } = Math
const both = [-1, 1]
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
export const roadX = (s: number) => 40 * sin(s / 232) - 14 * sin(s / 124)
export const heading = (s: number) => -Math.atan((roadX(s + 1) - roadX(s - 1)) * .5)
const point = (s: number, x: number, y: number) => v(roadX(s) + x, y, -s)

function asphalt() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 2048
  const ctx = canvas.getContext('2d')!
  const data = ctx.createImageData(canvas.width, canvas.height)
  for (let i = 0; i < data.data.length; i += 4) {
    const x = (i / 4) % 1024
    const lane = (x - 512) / 236
    const groove = Math.cos(4 * PI * lane)
    const tone = (Math.random() - .5) * 27 - 3 * groove + 3 * Math.sin(x * .3)
    data.data[i] = 64 + tone + x / 45
    data.data[i + 1] = 64 + tone + x / 75
    data.data[i + 2] = 78 + tone + x / 85
    data.data[i + 3] = 255
  }
  ctx.putImageData(data, 0, 0)
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = Math.random() < .5 ? '#15152317' : '#ffdec115'
    ctx.fillRect(Math.random() * 1024, Math.random() * 2048, 1 + Math.random() * 3, Math.random() * 58)
  }
  ctx.fillStyle = '#21223585'
  for (const x of [40, 276, 512, 748, 984]) ctx.fillRect(x + 4, 0, 2, 2048)
  ctx.fillStyle = '#fff4df'
  for (const x of [276, 512, 748]) {
    for (let i = 0; i < 3; i++) ctx.fillRect(x - 4, 2048 * i / 3 + 100, 9, 240)
  }
  const texture = new T.CanvasTexture(canvas)
  texture.wrapT = texture.wrapS = T.RepeatWrapping
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

// A stretch of verge is a single static mesh. Build faces in road coordinates
// so wide curves, the slip road, barriers and signs all share the same path.
class Scenery {
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []
  private start: number

  constructor(start: number) {
    this.start = start
  }

  face(color: number, ...points: T.Vector3[]) {
    const c = new T.Color(color)
    const offset = this.positions.length / 3
    for (const p of points) {
      this.positions.push(p.x, p.y, p.z + this.start)
      this.colors.push(c.r, c.g, c.b)
    }
    this.indices.push(offset, offset + 1, offset + 2)
    if (points.length === 4) this.indices.push(offset, offset + 2, offset + 3)
  }

  beam(a: T.Vector3, b: T.Vector3, width: number, color: number, light: number) {
    const dir = b.clone().sub(a).normalize()
    const r = dir.clone().cross(Math.abs(dir.y) < .95 ? v(0, 1, 0) : v(0, 0, 1)).normalize()
    const up = r.clone().cross(dir)
    r.multiplyScalar(width * .5)
    up.multiplyScalar(width * .5)
    const edge = (p: T.Vector3, i: number) => p.clone().addScaledVector(r, i % 3 ? 1 : -1)
      .addScaledVector(up, i < 2 ? 1 : -1)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      this.face(i === 0 || i === 3 ? light : color, edge(a, i), edge(a, j), edge(b, j), edge(b, i))
    }
  }

  palm(d: number, x: number, h: number) {
    const root = point(d, x, -1.5)
    const crown = root.clone().add(v(Math.sin(d) * 1.25, h, Math.cos(x) * 2))
    const mid = root.clone().lerp(crown, .56).add(v(.38, 0, -.4))
    this.beam(root, mid, .34, 0x23202b, 0x735150)
    this.beam(mid, crown, .23, 0x23202b, 0x735150)
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4 + d
      const direction = v(cos(a), 0, sin(a))
      const side = v(sin(a), 0, -cos(a))
      const length = 2.9 + Math.sin(i * 7 + x) * 1.18
      const top = crown.clone().addScaledVector(direction, length * .44)
      top.y += .4 + .64 * (i % 3)
      const end = crown.clone().addScaledVector(direction, length)
      end.y += i % 3 - 1.86
      for (const sign of both) {
        const edge = top.clone().addScaledVector(side, sign * length * .16)
        edge.y -= .32
        const tone = sign > 0 ? 0x141b2c : i % 3 === 2 ? 0x51403e : 0x29323c
        this.face(tone, crown, edge, top)
        this.face(tone, top, edge, end)
      }
    }
  }

  rock(d: number, x: number, radius: number, height: number, bush: boolean) {
    const base = point(d, x, -2)
    const tip = base.clone().add(v(radius * .23, height, -2))
    const angle = d * .46
    const edge = (i: number, high: boolean) => {
      const a = angle + 2 * PI * i / 7
      const r = high ? radius * (.52 + .14 * sin(a * 3)) : radius
      return base.clone().add(v(r * cos(a), high ? height * (.7 + .12 * sin(a * 2)) : 0, r * sin(a)))
    }
    for (let i = 0; i < 7; i++) {
      const sun = cos(angle + (i + .5) * 2 * PI / 7)
      const color = bush ? sun > .3 ? 0x38393b : 0x212433 : sun > .85 ? 0x754851 : sun > .35 ? 0x493646 : 0x302d41
      this.face(color, edge(i, false), edge(i + 1, false), edge(i + 1, true), edge(i, true))
      this.face(bush ? 0x75523b : sun > 0 ? 0xb36c5e : 0x634653, edge(i, true), edge(i + 1, true), tip)
    }
  }

  tower(d: number, x: number, h: number) {
    const width = 6 + 2 * Math.sin(d)
    const tile = (dx: number, y: number, z: number) => point(d + z, x + dx, y)
    for (const sign of both) {
      this.face(0x343448, tile(sign * width, -3, -7), tile(sign * width, -3, 7),
        tile(sign * width, h, 7), tile(sign * width, h, -7))
    }
    this.face(0x545166, tile(-width, -3, -7), tile(width, -3, -7), tile(width, h, -7), tile(-width, h, -7))
    for (let y = 2; y < h; y += 3.2) {
      const lit = Math.cos(y * d) > .2
      this.face(lit ? 0xffba80 : 0x737589, tile(-width + .6, y, -7.1), tile(width - .6, y, -7.1),
        tile(width - .6, y + .9, -7.1), tile(-width + .6, y + .9, -7.1))
    }
  }

  rail(d: number, x: number, next: number) {
    const a = (h: number) => point(d, x, h)
    const b = (h: number) => point(d + 4, next, h)
    this.beam(a(-.25), a(.85), .18, 0x362d39, 0x756570)
    this.face(0x504754, a(.36), b(.36), b(.76), a(.76))
    this.face(0xbba4a4, a(.62), b(.62), b(.74), a(.74))
    this.beam(a(.82), b(.82), .09, 0x67505a, 0xffc590)
    this.beam(a(.82), a(1), .13, 0xff592d, 0xffaf41)
  }

  lamp(d: number, x: number, dir: number) {
    const joint = point(d, x, 7.8)
    const top = point(d, x - 1.15 * dir, 8.7)
    const end = point(d, x - 2.9 * dir, 8.7)
    this.beam(point(d, x, 0), joint, .13, 0x363441, 0x755762)
    this.beam(joint, top, .12, 0x363441, 0x755762)
    this.beam(top, end, .19, 0x393745, 0x9c7e78)
    this.beam(top.add(v(0, -.13, 0)), end.add(v(0, -.13, 0)), .12, 0xffe4bc, 0xfffaca)
  }

  mesh(material: T.Material) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geometry.setIndex(this.indices)
    return new T.Mesh(geometry, material)
  }
}

function surface(from: number, to: number, ramp: boolean, material: T.Material) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = []
  for (let s = from; s <= to; s += 2) {
    for (const sign of both) {
      const x = ramp ? rampX(s) + sign * 2.64 : sign * 8.68
      const p = point(s, x, ramp ? .012 : 0)
      positions.push(p.x, p.y, p.z + from)
      uv.push(ramp ? .617 + sign * .089 : sign > 0 ? 1 : 0, (from % 36 + s - from) / 36)
    }
    const i = positions.length / 3 - 2
    if (i > 0) indices.push(i - 2, i - 1, i, i - 1, i + 1, i)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  return new T.Mesh(geometry, material)
}

function signboard(s: number, title: string, color: string, offset = 0, width = 10) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 160
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 768, 160)
  ctx.strokeStyle = ctx.fillStyle = '#fff8e8'
  ctx.lineWidth = 6
  ctx.strokeRect(8, 8, 752, 144)
  ctx.font = 'italic 800 96px "Barlow Condensed", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(title, 384, 113, 700)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const sign = new T.Mesh(new T.PlaneGeometry(width, width * .21),
    new T.MeshBasicMaterial({ map, toneMapped: false }))
  sign.position.copy(point(s - .23, offset, 6.5))
  return sign
}

// Low sun across the verge. Bake these silhouettes into the road chunks so
// distant trees, railings and pylons need no per-frame shadow-map pass.
function shadeRoad(shade: Scenery, d: number, x: number, bridge: boolean) {
  const shadow = (s: number, offset: number, w: number, reach: number) => {
    const a = point(s, offset, .044)
    const b = point(s + w, offset, .044)
    const delta = v(-reach, 0, reach * .62)
    shade.face(0x130f27, a, b, b.clone().add(delta), a.clone().add(delta))
  }
  shade.face(0x100c28, point(d,x,.04), point(d+4,x,.04),
    point(d+4,x-.92,.04), point(d,x-.92,.04))
  shadow(d, x, .145, 1.68)
  if (d % 40 === 0) {
    shadow(d, x, .16, 14)
    shadow(d - 8.6, x - 13.7, .28, 2)
  }
  if (bridge && d % 200 === 100) shadow(d, x, 2.1, 18)
  if (bridge || (d + 4) % 28 !== 0) return
  const length = 11 + 5 * cos(d)
  shadow(d, x, .38, length)
  const tip = point(d, x - length, .046)
  tip.z += length * .62
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4
    const dir = v(3 * sin(a), 0, 1.7 * cos(a))
    const mid = tip.clone().addScaledVector(dir, .54)
    const across = v(.46 * cos(a), 0, -.32 * sin(a))
    shade.face(0x151226, tip, mid.clone().add(across), tip.clone().add(dir), mid.sub(across))
  }
}

function buildStretch(start: number, material: T.Material, road: T.Material, shadow: T.Material) {
  // Build using absolute distances, but upload only local coordinates to
  // the GPU so paint, railings and texture detail stay stable on long runs.
  const g = new T.Group()
  g.position.z = -start
  const verge = new Scenery(start)
  const shade = new Scenery(start)
  const end = start + 200
  const district = start % 5000
  const bridge = district >= 1000 && district < 2000 || district >= 4000 && district < 4600
  g.add(surface(start, end, false, road))
  if (start < 180) g.add(surface(start, Math.min(180, end), true, road))
  for (let d = start; d < end; d += 4) {
    const paint = (x: number, next: number, color: number) => {
      verge.face(color, point(d, x - .088, .03), point(d, x + .088, .03),
        point(d + 4, next + .088, .03), point(d + 4, next - .088, .03))
    }
    const right = rampX(d) + 2, next = rampX(d + 4) + 2
    shadeRoad(shade, d, right + .48, bridge)
    verge.rail(d, -8.44, -8.44)
    verge.rail(d, right + .44, next + .44)
    paint(-8, -8, 0xffba37)
    paint(right, next, 0xfff2dc)
    if (d < 96) {
      paint(right - 4, next - 4, 0xffd25f)
      paint(8, 8, 0xfff2dc)
      if (d < 76) {
        verge.rail(d, 8.36, 8.36)
        verge.rail(d, right - 4.38, next - 4.38)
      }
    }
    if (d < 100) {
      verge.face(0x40353d, point(d, 8, -.05), point(d, right, -.05),
        point(d + 4, next, -.05), point(d + 4, 8, -.05))
    }
    for (const side of both) {
      const edge = side < 0 ? -8.63 : right + .63
      if (d % 40 === 0) verge.lamp(d, edge, side)
      if (bridge) {
        const arc = ((d + 100) % 200 - 100) / 100
        const height = (a: number) => 5 + 31 * a * a
        const cable = point(d, 9.6 * side, height(arc))
        verge.beam(cable, point(d + 4, 9.6 * side, height(arc + .04)), .32, 0x702f33, 0xcb5240)
        if (d % 12 === 0) verge.beam(point(d, 9.6 * side, -.5), cable, .105, 0x462d38, 0x883e43)
        if (d % 200 === 100) {
          verge.beam(point(d, 10.4 * side, -20), point(d, 10.4 * side, 39), 2.3, 0x8c3536, 0xe25d42)
          for (const y of [11, 22, 35]) {
            if (side === 1) verge.beam(point(d,-10.5,y), point(d,10.5,y), 1.8, 0x923b3a, 0xde533c)
          }
        }
      } else {
        const outside = side < 0 ? -10 : right + 2
        verge.face(0x352e39, point(d, edge - side, -.16), point(d, outside + side * 8, -1),
          point(d + 4, outside + side * 8, -1), point(d + 4, edge - side, -.16))
        if ((d + side * 4) % 28 === 0) {
          verge.palm(d, outside + side * 2, 9.8 + 3 * cos(d))
          if (sin(d) > 0) verge.palm(d + 3, outside + side * 4, 7.8 + cos(d))
        }
        if (d % 8 === 0) verge.rock(d, outside + side * 4, 3.6 + sin(d), 2.8 + sin(d * .71), true)
        verge.rock(d, outside + side * 1.4, 1.45 + cos(d), 2.1 + .43 * sin(d), true)
        for (let i = 0; i < 20; i++) {
          const root = point(d + i / 5, edge + side * (.7 + .48 * sin(d+i)), -.2)
          const tip = root.clone().add(v(.49 * cos(d*i), .6 + .48 * sin(i*d), .15))
          verge.face(i % 3 ? 0x814931 : 0xffae5a, root, tip, root.clone().add(v(.12,0,.17)))
        }
        if (district >= 3000 && district < 3800) {
          if (d % 20 === 0) verge.tower(d, side * (35 + 9 * cos(d)), 16 + 33 * (1 + sin(d)))
        } else if (side === -1 && d % 20 === 0) {
          verge.rock(d, -31, 20, 23 + 12 * sin(d * .043), false)
        }
      }
    }
    if (d === 40 || d === 300 || d > 0 && d % 1000 === 0) {
      const offset = d === 40 ? rampX(d) : 0
      const span = d === 40 ? 3.1 : 9
      for (const sign of both) {
        const x = offset + sign * span
        verge.beam(point(d,x,-1), point(d,x,6.8), .25, 0x3b3548, 0xb69081)
      }
      verge.beam(point(d,offset-span,6.45), point(d,offset+span,6.45), .28, 0x393944, 0xac7c75)
      const board = d === 40 ? signboard(d, 'SUNSET COAST', '#156b61', offset, 6.5)
        : d === 300 ? signboard(d, 'ONCOMING TRAFFIC', '#9a332b')
        : signboard(d, `${d / 1000} KM`, '#1e5f61', 0, 8)
      board.position.z += start
      g.add(board)
    }
  }
  const shadows = shade.mesh(shadow)
  shadows.renderOrder = -3
  g.add(verge.mesh(material), shadows)
  return g
}

export class Course {
  group = new T.Group()
  private road = new T.MeshBasicMaterial({ map: asphalt(), toneMapped: false })
  private paint = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false })
  private shade = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .38,
    depthWrite: false, side: T.DoubleSide, toneMapped: false, forceSinglePass: true })
  private stretches = new Map<number, T.Group>()

  constructor() {
    this.update(0)
  }

  update(distance: number) {
    // Keep the last stretch alive for the rear-view mirror.
    const first = Math.floor((distance - 180) / 200) * 200
    const last = Math.floor((distance + 560) / 200) * 200
    for (let s = first; s <= last; s += 200) {
      if (this.stretches.has(s)) continue
      const stretch = buildStretch(s, this.paint, this.road, this.shade)
      this.stretches.set(s, stretch)
      this.group.add(stretch)
    }
    for (const [s, stretch] of this.stretches) {
      if (s >= first && s <= last) continue
      this.stretches.delete(s)
      this.group.remove(stretch)
      for (const mesh of stretch.children) {
        if (!(mesh instanceof T.Mesh)) continue
        mesh.geometry.dispose()
        // Only signboards own their material and texture.
        if (mesh.material !== this.road && mesh.material !== this.paint && mesh.material !== this.shade) {
          mesh.material.map.dispose()
          mesh.material.dispose()
        }
      }
    }
  }
}
