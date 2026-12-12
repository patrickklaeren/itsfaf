import * as T from 'three'
import { CARS } from './game.ts'

type Detail = 'hero' | 'race' | 'traffic'
type Point = T.Vector3
type Section = (u: number, v: number) => Point
type Finish = T.MeshStandardMaterial | T.MeshBasicMaterial
const { sin, cos, PI, abs, max, min } = Math
const { lerp, smoothstep } = T.MathUtils
const p = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const sample = <A>(n: number, fn: (t: number) => A) => Array.from({ length: n + 1 }, (_, i) => fn(i / n))
const sides = [-1, 1]

// Envelope in metres. The last four stations are the windscreen base, roof ends
// and rear screen base. Wheelbase, greenhouse and overhangs vary independently.
const bodies = [
  // half-length, half-width, axle, tyre, nose, belt, tail, roof, glass stations
  [2.23, .99, 1.32, .349, .638, .838, .94, 1.337, -.95, -.14, .61, 1.53],
  [1.92, .90, 1.21, .323, .716, .888, .93, 1.491, -1.16, -.46, 1.25, 1.85],
  [2.36, .96, 1.42, .341, .673, .875, .96, 1.433, -1.13, -.37, .87, 1.82],
  [2.40, 1.0, 1.40, .361, .795, .907, .99, 1.395, -.78, -.05, .70, 1.65],
  [2.27, 1.02, 1.31, .357, .512, .812, .92, 1.169, -1.43, -.38, .28, 1.42],
  [2.08, .96, 1.28, .344, .741, .872, .95, 1.448, -1.01, -.42, .76, 1.51],
  [2.02, .93, 1.23, .330, .596, .782, .84, 1.216, -.8, -.21, .52, 1.15],
  [2.36, .97, 1.43, .350, .696, .881, .96, 1.422, -1.18, -.41, 1.50, 2.22],
  [2.32, 1.04, 1.39, .370, .504, .820, .97, 1.134, -1.54, -.45, .38, 1.65],
  [2.17, .93, 1.30, .331, .723, .831, .91, 1.387, -.70, -.14, .70, 1.39],
  [2.42, 1.0, 1.52, .369, .902, 1.12, 1.14, 2.06, -1.89, -1.32, 2.08, 2.37],
]

// Accumulate connected grids, then issue one draw per finish. Traffic shares
// a vertex-coloured material so a distant car costs just a body and lamps.
class Coachwork {
  parts = new Map<Finish, { xyz: number[], index: number[], rgb: number[] }>()
  plain?: T.MeshStandardMaterial
  shade?: (x: number, y: number, z: number) => number

  grid(mat: Finish, rows: Point[][]) {
    const key = this.plain && mat instanceof T.MeshStandardMaterial ? this.plain : mat
    let batch = this.parts.get(key)
    if (!batch) {
      batch = { xyz: [], index: [], rgb: [] }
      this.parts.set(key, batch)
    }
    const { xyz, index, rgb } = batch
    const w = rows[0].length
    rows.forEach((row, i) => row.forEach(({ x, y, z }, j) => {
      const a = xyz.length / 3
      xyz.push(x, y, z)
      if (key === this.plain) rgb.push(mat.color.r, mat.color.g, mat.color.b)
      else if (mat.vertexColors && this.shade) {
        const light = this.shade(x, y, z)
        rgb.push(light, light, light)
      }
      if (i && j) index.push(a - w - 1, a - w, a, a - w - 1, a, a - 1)
    }))
  }

  patch(mat: Finish, n: number, m: number, fn: Section) {
    this.grid(mat, sample(m, v => sample(n, u => fn(u, v))))
  }

  // A closed prism between two correspondingly ordered outlines.
  solid(mat: Finish, a: Point[], b: Point[]) {
    a.forEach((corner,i) => {
      const j=(i+1)%a.length
      this.grid(mat, [[corner, a[j]], [b[i], b[j]]])
    })
    for (const face of [a, b]) this.grid(mat, [face, face.map(() => face[0])])
  }

  box(mat: Finish, center: Point, w: number, h: number, l: number) {
    const end = (z: number) => [p(-w, -h, z), p(w, -h, z), p(w, h, z), p(-w, h, z)]
      .map(q => q.multiplyScalar(.5).add(center))
    this.solid(mat, end(-l), end(l))
  }

  line(mat: Finish, points: Point[], radius: number, n = 5) {
    const rows = points.map((q, i) => {
      const dir = points[min(points.length - 1, i + 1)].clone().sub(points[max(0, i - 1)]).normalize()
      const up = abs(dir.y) > .95 ? p(0, 0, 1) : p(0, 1, 0)
      const a = up.cross(dir).normalize()
      const b = dir.cross(a)
      return sample(n, t => q.clone().addScaledVector(a, radius * cos(2 * PI * t)).addScaledVector(b, radius * sin(2 * PI * t)))
    })
    this.grid(mat, rows)
  }

  build(parent: T.Group) {
    this.parts.forEach(({ xyz, index, rgb }, mat) => {
      const geo = new T.BufferGeometry()
      geo.setIndex(index)
      geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
      if (rgb.length) geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
      geo.computeVertexNormals()
      parent.add(new T.Mesh(geo, mat))
    })
  }
}

export class Vehicle extends T.Group {
  wheels: T.Group[] = []
  plumes = new T.Group()
  brake = new T.MeshBasicMaterial({ color: 0xff2220, toneMapped: false, side: T.DoubleSide })
  radius = .34

  drive(distanceMetres: number, steer: number, braking: boolean, boost = false) {
    for (const pivot of this.wheels) {
      pivot.children[0].rotation.x = -distanceMetres / this.radius
      if (pivot.position.z < 0) pivot.rotation.y = -.34 * steer
    }
    this.brake.color.set(braking ? 0xff8875 : 0xfa1621)
    this.plumes.visible = boost
    this.plumes.scale.z = .82 + .17 * sin(distanceMetres * 1.8)
  }

  dispose() {
    const unique = new Set<T.BufferGeometry | T.Material>([this.brake])
    this.traverse(mesh => {
      if (mesh instanceof T.Mesh) {
        unique.add(mesh.geometry)
        unique.add(mesh.material)
      }
    })
    unique.forEach(resource => resource.dispose())
  }
}

export function createVehicle(index: number, quality: Detail = 'hero'): Vehicle {
  const car = new Vehicle()
  const model = CARS[index]
  const van = index === 10
  const [L, W, axle, r, nose, belt, tail, roof, front, header, rearHeader, rear] = bodies[index]
  car.radius = r
  const hero = quality === 'hero', low = quality === 'traffic'
  const sports = index === 4 || index === 8
  const retro = index === 3 || index === 9
  const estate = index === 7 || index === 1 || van
  const open = index === 6
  const rally = index === 5
  const trim = index === 0 || sports || rally
  const n = hero ? 16 : low ? 3 : 8
  const m = hero ? 8 : low ? 1 : 4
  const shell = new Coachwork()
  const standard = (color: T.ColorRepresentation, roughness: number, metalness: number, envMapIntensity = 1) =>
    new T.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity, side: T.DoubleSide })
  const lit = (color: number) => new T.MeshBasicMaterial({ color, toneMapped: false, side: T.DoubleSide })
  const color = model?.color ?? '#d6deea'
  const paint = hero ? new T.MeshPhysicalMaterial({
    color, metalness: .39, roughness: .201, envMapIntensity: .88,
    clearcoat: .88, clearcoatRoughness: .12, side: T.DoubleSide,
  }) : standard(color, .235, .25, .82)
  paint.vertexColors = !low
  const glass = standard('#122038', .148, .50, .57)
  const carbon = standard('#171b23', .35, .41, .70)
  const rubber = standard('#14151a', .76, .06, .64)
  const voids = standard('#06070c', .78, .08, .18)
  const alloy = standard('#9da7b5', .25, .77, .93)
  const gunmetal = standard('#484d59', .31, .59, .88)
  const accent = standard(rally ? '#1687ff' : '#f04418', .31, .28)
  const lamp = lit(retro ? 0xffedce : 0xe5faff)
  const running = low ? lamp : lit(0x92caff)
  const amber = lit(0xffb742)
  const red = low ? car.brake : lit(0x861222)
  if (low) {
    shell.plain = standard('#ffffff', .42, .16)
    shell.plain.vertexColors = true
  }

  // Loft the body along its centreline. The squared ends curl around the
  // bumper, while the outer shoulder rises over each wheel opening.
  const sill = rally || van ? .201 : sports ? .132 : .166
  const arch = r + (rally || van ? .052 : .026)
  const flare = (z: number) => Math.exp(-(((abs(z) - axle) / .55) ** 2))
  const width = (z: number) => W * (.956 + .044 * flare(z)
    - .044 * smoothstep(abs(z), L - .52, L) - (sports ? .05 : .02) * Math.exp(-(z ** 2)))
  const plan = (u: number, z: number) => z - Math.sign(z) * smoothstep(abs(z), L - .54, L)
    * ((retro ? .035 : .095) * u * u + (van ? .056 : .114) * u ** 8)
  const deck = (u: number, z: number) => {
    const shoulder = smoothstep(abs(u), .47, .851) * (sports ? .132 : .089) * flare(z)
    const hood = lerp(nose, belt, Math.min(1, (z + L) / (front + L + .22)) ** .74)
    const height = lerp(hood, tail, smoothstep(z, front - .15, rear + .07))
    return height + shoulder - .031 * u * u - .057 * u ** 14
  }
  // Paint under the rockers and in the shadow of the windshield picks up
  // much less sky. Bake this into the mesh instead of adding shadow passes.
  shell.shade = (x,y,z) => {
    const v = (y - sill) / (deck(1,z) - sill)
    const beltLight = .32 + 1.01 * smoothstep(v,0,.93) + .23 * smoothstep(v,.8,.92) - .63 * smoothstep(v,.97,1.13)
    const underGlass = Math.exp(-(((z-front-.13*x*x)/.16)**2)) * (1-smoothstep(abs(x),.64,.86))
    return beltLight * (1-.52*underGlass)
  }
  const top = (u: number, z: number, lift = 0) => p(u * width(z), deck(u,z) + lift, plan(u,z))
  const lower = (z: number) => {
    const d = abs(abs(z) - axle)
    return d > arch + 1e-7 ? sill : r + Math.sqrt(max(0, arch * arch - d * d))
  }
  const skin = (z: number, y: number) => {
    const v = T.MathUtils.clamp((y - sill) / (deck(1,z) - sill), 0, 1)
    return width(z) - .057 * (1 - v) ** 2 - .044 * sin(PI * v) * (1 - flare(z))
      + .024 * smoothstep(v, .54, .82) - .024 * smoothstep(v, .84, 1)
  }
  const side = (sign: number, z: number, y: number, lift = 0) => p(sign * (skin(z, y) + lift), y, plan(1, z))
  const end = (sign: number, u: number, y: number, lift = 0) => p(
    skin(sign * L, y) * u, y, plan(u, sign * L) + sign * lift
  )
  const stations = sample(n * 2, t => lerp(-L, L, t))
  for (const s of sides) {
    const z = s * axle
    stations.push(z - arch - .002, z + arch + .002, ...sample(n * 2, t => z - arch * cos(PI * t)))
  }
  stations.sort((a,b) => a-b)
  const across = low ? [-1, -.84, 0, .84, 1] :
    [...new Set([...sample(2*n, t => t*2-1), -.98, -.93, .93, .98])].sort((a,b) => a-b)
  shell.grid(paint, stations.map(z => across.map(u => top(u,z))))
  const folds = low ? [0, 1] : [0, .15, .34, .54, .7, .82, .862, .94, 1]
  for (const s of sides) {
    shell.grid(paint, stations.map(z => folds.map(v => side(s, z, max(lower(z),lerp(sill, deck(1,z), v))))))
    shell.grid(paint, across.map(u => folds.map(t => end(s, u, lerp(sill, deck(u,s*L), t)))))
    for (const axis of sides) {
      const center = axis * axle
      const contour = (rad: number) => [
        [center - rad, sill],
        ...sample(n * 2, t => [center - cos(PI*t) * rad, r + sin(PI*t) * rad]),
        [center + rad, sill],
      ]
      const opening = contour(arch)
      shell.grid(voids, opening.map(([z,y]) => [side(s,z,y,.001), p(.57*s, y, z), p(.57*s,sill,center)]))
      if (!low) {
        const edge = contour(arch + .046)
        shell.grid(rally ? carbon : paint, opening.map(([z,y],i) => [
          side(s,z,y,.001), side(s,z,y,.024), side(s,edge[i][0],edge[i][1],.001),
        ]))
      }
    }
  }
  shell.box(voids, p(0, sill + .067, 0), W*1.4, .155, L*2 - .29)
  shell.box(voids, p(0, .444, 0), W*1.30, .402, axle*2 + .25)

  // Match the screens, pillars and the roof at their shared boundary curves.
  const curve = van ? .045 : retro ? .087 : .151
  const halfGlass = van ? .87 : W * (sports ? .835 : .857)
  const halfRoof = halfGlass * (van ? .925 : sports ? .755 : .826)
  const screen = (back: boolean, u: number, t: number) => {
    const d = back ? -1 : 1
    const base = (back ? rear : front) + d * curve * u*u
    const crown = (back ? rearHeader : header) + d * curve * .58 * u*u
    const h0 = deck(halfGlass*u / width(base), base) - .012
    return p(lerp(halfGlass, halfRoof, t) * u, lerp(h0, roof - .058*u*u, t + .21*t*(1-t)),
      lerp(base, crown, t) - .061*d*t*(1-t))
  }
  const roofPoint = (u: number, v: number, lift = 0) =>
    screen(false, u, 1).lerp(screen(true, u, 1), v).add(p(0, .032*sin(PI*v) + lift, 0))
  const flank = (s: number, u: number, v: number) => {
    const a = screen(false,s,v), b = screen(true,s,v)
    const q = a.lerp(b,u)
    q.x += .105*s*v*(1-v)*sin(PI*u)
    const z = lerp(screen(false,s,0).z,screen(true,s,0).z,u)
    const rise = deck(halfGlass / width(z),z) - .012 - lerp(screen(false,s,0).y,screen(true,s,0).y,u)
    q.y += rise*(1-v) + .032*sin(PI*u)*v
    return q
  }
  for (const back of [false, true]) {
    if (back && open) continue
    const glassPt = (u: number, v: number) => screen(back, 2*u-1,v)
    shell.patch(glass, n*2, m, glassPt)
    if (!low) {
      for (const edge of [0,1]) shell.line(carbon, sample(n*2,t => glassPt(t,edge)), .014)
      for (const s of sides) {
        const pillar = sample(m, t => screen(back,s,t))
        if (!open) pillar.push(roofPoint(s,back ? .92 : .08))
        shell.line(back ? carbon : paint, pillar, .025,8)
        if (hero && !back) {
          const wiper = sample(m,t=>screen(false,s*(.80-.735*t),.058+.031*t).add(p(0,.004,-.006)))
          shell.line(carbon,wiper,.007)
          shell.line(carbon,[screen(false,s*.731,.042),wiper[m/2]],.009)
        }
      }
    }
  }
  if (open) {
    shell.box(carbon,p(0,belt+.03,.28),1.43,.139,1.37)
    for (const s of sides) {
      const x = s*.398
      const seat = (y:number,w:number,h:number) => shell.patch(carbon,n,n,
        (u,v)=>p(x+w*cos(2*PI*u)*sin(PI*v),y+h*cos(PI*v),.475+.125*sin(2*PI*u)*sin(PI*v)))
      seat(.924,.223,.184)
      seat(1.069,.13,.115)
      shell.line(alloy, sample(n,t => p(x-.226*cos(PI*t), .88 + .30*sin(PI*t), .66)), .036)
    }
  } else {
    shell.patch(sports || index === 1 ? carbon : paint,n*2,m,(u,v) => roofPoint(u*2-1,v))
    for (const s of sides) {
      const f = (u: number,v: number) => flank(s,u,v)
      const pillar = estate ? .10 : sports ? .32 : .196
      const windowEnd = van ? .331 : 1-pillar
      shell.patch(glass,n,m,(u,v) => f(u*windowEnd,v))
      shell.patch(paint,van ? n : m,m,(u,v) => f(windowEnd+(1-windowEnd)*u,v))
      if (low) continue
      shell.line(carbon,sample(n,t => f(t*windowEnd,0)), .017)
      shell.line(sports ? carbon : paint, sample(n,t => f(t,1)), .023)
      shell.line(carbon, sample(m,t => f(windowEnd,t)), .016)
      if (!sports && !van) {
        const divider = estate || index === 2 || rally ? .46 : .624
        shell.patch(carbon,1,m,(u,v) => f(divider + u*.048,v).add(p(.006*s,0,0)))
      }
    }
  }

  // Wrap the grille, optics and diffuser around each bumper. Band coordinates
  // are given as [x, y] pairs in the elevation, before the bumper curves back.
  const panel = (mat: Finish, face: number, a: number[], b: number[], c: number[], d: number[], depth = .009) =>
    shell.patch(mat, max(1,Math.ceil(n*abs(b[0]-a[0])*1.65)), 1, (u,v) => end(face,
      lerp(lerp(a[0],b[0],u), lerp(d[0],c[0],u),v),
      lerp(lerp(a[1],b[1],u), lerp(d[1],c[1],u),v), depth))
  const vent = (mat: Finish, face: number, bottom: number, topY: number, bottomW: number, topW: number, depth = .009) =>
    panel(mat,face,[-bottomW,bottom],[bottomW,bottom],[topW,topY],[-topW,topY],depth)
  const ventY = nose - (retro || van ? .31 : sports ? .134 : .18)
  vent(voids,-1,sill+.021,ventY,.6,.464)
  if (!sports) vent(carbon,-1,nose-.146,nose-.055,.406,.487)
  if (retro || van) vent(voids,-1,nose-.247,nose-.04,.879,.913,.012)
  if (hero) {
    for (let y=sill+.04; y<ventY; y+=.025) {
      const r0 = lerp(.568,.443,(y-sill)/(ventY-sill))
      vent(gunmetal,-1,y,y+.007,r0,r0-.004,.017)
    }
    for (let i=-13; i<=13; i++) {
      const x = i*.032
      panel(carbon,-1,[x,sill+.025],[x+.006,sill+.025],[x+.006,ventY],[x,ventY],.019)
    }
    if (!sports) {
      // A pair of satin, offset chevrons on the grille.
      for (const s of sides) panel(alloy,-1,[0,nose-.135],[s*.08,nose-.07],[s*.04,nose-.07],[0,nose-.10],.026)
    }
  }
  const ring = (mat: Finish, face: number, x: number,y: number,rad: number, thickness: number, lift: number) => {
    shell.patch(mat,n*2,1,(u,v) => end(face,x+(rad-v*thickness)*cos(2*PI*u),y+(rad-v*thickness)*sin(2*PI*u),lift))
  }
  if (index === 2 || index === 7) {
    vent(index === 2 ? lamp : alloy,-1,nose-.073,nose-.055,.492,.493,.032)
    if (index === 7) vent(voids,-1,sill+.023,nose-.065,.422,.397,.012)
  }
  if (index === 9) {
    vent(alloy,-1,nose-.293,nose-.246,.972,.971,.046)
    vent(alloy,1,sill+.142,sill+.190,.934,.964,.04)
    for (const s of sides) shell.line(alloy,sample(n,t => side(s,lerp(-L+.097,L-.081,t),deck(1,lerp(-L+.097,L-.081,t))-.031,.006)),.013)
  }
  if (index===3 || rally) {
    // Muscle intake above the bonnet, or a rally cabin air scoop.
    const scoop = (u: number,v: number,h: number) => rally ?
      roofPoint(u*(.364-.058*v),.068+v*.4,.002+h*(.081-.072*v)) :
      top(u*(.318-.069*v),-L+.544+v*.958,.002+h*(.117-.094*v))
    shell.patch(carbon,n,m,(u,v)=>scoop(2*u-1,v,1))
    shell.patch(voids,n,1,(u,v)=>scoop(2*u-1,0,v))
    for(const s of sides) shell.patch(carbon,m,1,(u,v)=>scoop(s,u,v))
    if(rally) {
      shell.box(carbon,p(0,.487,-L-.052),.952,.17,.108)
      for(const x of [-.36,-.12,.12,.36]) {
        ring(carbon,-1,x,.487,.117,.117,.133)
        ring(alloy,-1,x,.487,.103,.103,.143)
        ring(lamp,-1,x,.487,.084,.084,.148)
      }
    }
  }
  if (index===1 || index===8) {
    const stripe = (t:number) => index===1 ? .149+.245*t : (2*t-1)*.112
    shell.patch(carbon,4,n,(u,v) => top(stripe(u),lerp(-L,front+.04,v),.006))
    shell.patch(carbon,4,n,(u,v) => top(stripe(u),lerp(rear-.01,L,v),.006))
  }
  const lightTop = tail-.091
  vent(voids,1,lightTop-.212,lightTop,.86,.95,.019)
  vent(carbon,1,sill-.012,sill+.175,.93,.79,.018)
  vent(voids,1,sill+.173,sill+.318,.305,.36)
  const roundBack = retro || index===0 || index===4
  if (!roundBack) vent(red,1,lightTop-.086,lightTop-.035,.91,.92,.027)
  if (!low) {
    for (let i=0; i<3; i++) {
      const y = lightTop-.181+.026*i
      vent(carbon,1,y,y+.008,.369,.372,.025)
    }
    for (const s of sides) {
      panel(alloy,1,[0,lightTop-.13],[s*.071,lightTop-.064],[s*.041,lightTop-.064],[0,lightTop-.098],.038)
    }
  }
  const exhaustX = sports ? .23 : .605
  for (const s of sides) {
    if (retro || rally || open || index === 1) {
      const twin = index===3 || index===9
      for (const u of (twin ? [.595,.798] : [.711])) {
        const radius = twin ? .106 : .138
        const y = nose - (twin ? .148 : .169)
        ring(carbon,-1,s*u,y,radius,radius,.023)
        ring(retro ? alloy : lamp,-1,s*u,y,radius*.818,.016,.031)
        ring(retro || rally ? lamp : glass,-1,s*u,y,radius*.664,radius*.664,.036)
        if (!retro && !rally) ring(lamp,-1,s*u,y,radius*.324,radius*.324,.041)
      }
    } else if (sports) {
      const lens = (u: number, v: number, lift: number) =>
        top(s*(lerp(.392,.807,v)+u*lerp(.501,.111,v)),-L+.013+v*.446,lift)
      shell.patch(glass,n,m,(u,v) => lens(u,v,.006))
      shell.patch(lamp,m,1,(u,v)=>lens(u*.94+.032,v*.062+.036,.013))
      shell.patch(lamp,m,1,(u,v)=>lens(.862+.067*v,.061+u*.819,.014))
      if (index===8) shell.patch(running,m,1,(u,v)=>lens(.652+.079*v,.071+u*.599,.014))
      panel(lamp,-1,[s*.414,nose-.034],[s*.886,nose-.079],[s*.898,nose-.052],[s*.455,nose-.014],.013)
    } else {
      // Angled LED pods, with the lens rising back into the bonnet.
      const eye = (u: number,v: number, d: number) => {
        const t = s*(.424+.49*u+.073*v*(1-u))
        return end(-1,t,lerp(nose-.158+.034*u,deck(t,-L)+.002,v),d)
      }
      shell.patch(voids,n,2,(u,v) => eye(u,v,.008))
      shell.patch(lamp,n,1,(u,v) => eye(.041+.919*u,.091+(low ? .44 : .171)*v,.016))
      if (!low) {
        for (let j=0;j<3;j++) shell.patch(running,2,1,(u,v) => eye(.19+j*.211+.138*u+.045*v,.45+v*.338,.029))
        shell.patch(lamp,2,1,(u,v) => eye(.934+.036*u,.15+.61*v,.028))
        const lens = (u:number,v:number,h:number) =>
          top(s*(lerp(.497,.836,v)+u*lerp(.417,.069,v)), -L+.27*v,h)
        shell.patch(glass,n,m,(u,v) => lens(u,v,.005))
        shell.patch(lamp,n,1,(u,v) => lens(.915-.052*v,u*.827,.008))
        shell.patch(voids,n,1,(u,v)=>eye(u,1,.009).lerp(lens(u,0,.005),v))
      }
    }
    const inlet = (mat: Finish, u0: number, u1: number, y: number, h: number, d: number) =>
      panel(mat,-1,[s*u0,y],[s*u1,y],[s*(u1-.033),y+h],[s*(u0+.07),y+h],d)
    const h = ventY-sill-.041
    inlet(voids,.644,.94,sill+.041,h,.011)
    if (!low) {
      for (let i=0;i<3;i++) {
        const t=i/3
        const a = s*(.691+t*.063), b = s*(.933-t*.021)
        const y = sill+.071+t*h
        panel(gunmetal,-1,[a,y],[b,y],[b,y+.013],[a,y+.013],.021)
      }
      const edge = (u: number) => end(-1,s*lerp(.593,.461,u),lerp(sill+.014,ventY,u),.021)
      shell.line(carbon,sample(m, edge),.017)
      if (hero) {
        const marker = (t:number) => side(s, -L+.195+t*.096, nose-.158+.031*t,.009)
        shell.line(amber,sample(3,marker),.009)
      }
    }
    if (roundBack) {
      for (const x of [.501,.754]) {
        ring(red,1,s*x,lightTop-.104,.096,.096,.028)
        ring(car.brake,1,s*x,lightTop-.104,.077,.024,.038)
        if (!low) ring(voids,1,s*x,lightTop-.104,.042,.042,.039)
      }
    } else {
      panel(car.brake,1,[s*.414,lightTop-.095],[s*.866,lightTop-.137],[s*.923,lightTop-.036],[s*.401,lightTop-.036],.037)
      if (estate || index===8) {
        for (const x of [.51,.633,.756]) {
          panel(voids,1,[s*x,lightTop-.142],[s*(x+.028),lightTop-.142],
            [s*(x+.089),lightTop-.02],[s*(x+.061),lightTop-.02],.043)
        }
      }
    }
    if (!low) {
      for (const x of (index===0 || index===3 ? [exhaustX-.069,exhaustX+.069] : [exhaustX])) {
        const z = plan(x/W,L) + .071
        shell.line(alloy,[p(s*x,sill+.052,z-.17),p(s*x,sill+.052,z)],.061,n)
        shell.patch(voids,n,1,(u,v) => p(s*x+cos(u*2*PI)*v*.054,sill+.052+sin(u*2*PI)*v*.054,z+.001))
      }
      const fin = [p(s*.333,.091,L-.37),p(s*.333,.109,L+.049),p(s*.333,sill+.11,L+.012),p(s*.333,sill+.09,L-.48)]
      shell.solid(carbon,fin,fin.map(q => q.clone().add(p(.015,0,0))))
    }
  }
  if (!low) {
    // Extruded front air dam, rear plate and raised lettering.
    const lip = (t: number, y: number, z: number) => {
      const u = 2*t-1
      return p(u*W, sill+y+.021*u*u, plan(u,-L)+z+.091*abs(u)**8)
    }
    for (const [y0,z0,y1,z1] of [[-.046,-.08,0,-.08],[0,-.08,.015,.06],[-.046,-.08,-.046,.114]]) {
      shell.patch(carbon,n*2,1,(u,v) => lip(u,lerp(y0,y1,v),lerp(z0,z1,v)))
    }
    for(const t of [0,1]) {
      const s = 2*t-1
      const tip = (h:number) => [
        lip(t,h,-.08),p(s*W,sill+h+.021,-axle-arch-.057),
        p(s*(W-.14),sill+h+.021,-axle-arch-.057),lip(t-.068*s,h,-.069),
      ]
      shell.solid(carbon,tip(-.046),tip(.003))
      shell.patch(carbon,n,1,(u,v) => lip(t===0 ? u*.5 : 1-u*.5,lerp(-.046,.015,v),lerp(.114,.06,v)))
    }
    shell.box(carbon,p(0,sill+.244,L+.016),.51,.135,.024)
    const glyphs = [
      [[1,0],[1,3]],
      [[0,3],[2,3],[1,3],[1,0]],
      [[2,3],[0,3],[0,1.5],[2,1.5],[2,0],[0,0]],
      [[0,0],[0,3],[2,3],[0,3],[0,1.5],[1.5,1.5]],
      [[0,0],[0,3],[2,3],[2,0],[2,1.5],[0,1.5]],
      [[0,0],[0,3],[2,3],[0,3],[0,1.5],[1.5,1.5]],
    ]
    glyphs.forEach((letter,i) => {
      for(let j=1;j<letter.length;j++) {
        shell.line(lamp,letter.slice(j-1,j+1).map(([u,v]) => p((i-2.5)*.073+(u-1)*.021,sill+.21+v*.023,L+.032)),.006,4)
      }
    })
    if (estate && !van) {
      for (const s of sides) shell.line(gunmetal,sample(n,t => roofPoint(s*.82,t,.032)),.021)
    }
  }

  for (const s of sides) {
    // Mirror stalks, belt line, door seams and skirts.
    const mirrorZ = front+.308
    const mirrorY = deck(.84,mirrorZ)+.094
    shell.line(carbon,[p(s*.805,mirrorY-.089,mirrorZ+.048),p(s*(W+.08),mirrorY,mirrorZ)],.026)
    shell.patch(trim ? carbon : paint,n,m+1,(u,v) => p(
      s*(W+.064+.147*cos(2*PI*u)*sin(PI*v)),
      mirrorY-.059*cos(PI*v)+.014*cos(2*PI*u)*sin(PI*v), mirrorZ+.104*sin(2*PI*u)*sin(PI*v)))
    if (low) continue
    shell.patch(glass,n,1,(u,v) => p(s*(W+.064)+.116*v*cos(2*PI*u),mirrorY+.05*v*sin(2*PI*u),mirrorZ+.091))
    if (hero && !retro) {
      const signal = sample(m,t => p(s*(W+.064+.15*sin(1.32*t)),mirrorY-.005+.014*t,mirrorZ-.106*cos(1.32*t)))
      shell.line(running,signal,.005)
    }
    const endZ = axle - arch
    const skirt = (z: number, y: number) => side(s,z,y,.077)
    const blade = [skirt(-endZ,sill-.036),skirt(-endZ,sill+.035),skirt(endZ-.26,sill+.056),
      skirt(endZ,sill+.17),skirt(endZ,sill-.038)]
    shell.solid(carbon,blade,blade.map(q => q.clone().add(p(-s*.096,0,0))))
    if (sports) {
      const inlet = (u: number,v: number,lift: number) => side(s,
        lerp((index===4 ? .031 : -.288)+v*.17,endZ-.045-.082*v,u),
        .259+u*.057+v*lerp(.057,.415,u),lift)
      shell.patch(voids,n,m,(u,v)=>inlet(u,v,.012))
      shell.patch(carbon,n,m,(u,v)=>inlet(u,.104+.172*v,.026+v*.012))
      shell.line(paint,sample(n,t=>inlet(t,1,.012)),.021)
    }
    if (rally) {
      shell.patch(accent,n,m,(u,v)=>side(s,lerp(-endZ+.039,endZ-.034,u),.248+v*.102+.209*u*u,.01))
      for (const a of sides) shell.box(accent,p(s*(W-.174),.194,a*axle+arch+.021),.29,.233,.033)
    }
    if (!hero) continue
    const z1 = max(-endZ+.051,front+.181)
    const z2 = min(endZ-.091, rearHeader+.142)
    const dz = index===2 || estate || rally ? .097 : z2
    for (const z of new Set([z1,dz,z2])) {
      shell.line(voids,sample(m,t => {
        const u = z+.041*(1-t)
        return side(s,u,lerp(sill+.089,deck(1,u),t),.003)
      }),.004)
    }
    for (const z of new Set([dz,z2])) {
      const x = z-.134, y = deck(1,x)-.109
      shell.box(carbon,side(s,x,y,.004),.019,.034,.151)
      shell.box(gunmetal,side(s,x,y+.007,.016),.013,.022,.133)
    }
    shell.line(voids, sample(n,t => side(s,lerp(z1+.041,z2+.041,t),sill+.091,.004)),.004)
    const bonnet = (t: number) => top(s*(.55+.159*t),lerp(-L+.063,front+.056,t),.004)
    shell.line(carbon, sample(n,bonnet),.004)
    if (trim || index===3) {
      const slot = (u: number,v: number,y: number) =>
        top(s*(.251+.204*u+.091*v),-L+.559+.337*v+.044*u,y)
      shell.patch(voids,m,m,(u,v) => slot(u,v,.007))
      for (let i=0; i<4; i++) shell.patch(gunmetal,m,1,(u,v) => slot(.03+u*.94,.1+i*.22+.095*v,.009+.009*v))
      if (!sports) for (let i=0; i<3; i++) {
        const z = -.666+i*.074
        shell.patch(carbon,1,m,(u,v) => side(s,z+.042*u+v*.094,.404+.19*v,.006))
      }
    }
    if (index===0) {
      shell.patch(carbon,n,m,(u,v) => side(s,lerp(.22+v*.52,endZ-.03,u),
        sill+.081+(.36*v+.045)*u,.008))
    }
  }
  if (index===3 || index===9 || rally) {
    for (const s of sides) {
      const stripe = rally ? accent : carbon
      shell.patch(stripe,2,n,(u,v) => top(s*(.034+.162*u),lerp(-L,front+.08,v),.008))
      shell.patch(stripe,2,n,(u,v) => roofPoint(s*(.045+.216*u),v,.006))
      shell.patch(stripe,2,n,(u,v) => top(s*(.034+.162*u),lerp(rear-.082,L,v),.007))
    }
  }

  if (trim || index===1 || index===3) {
    const z = estate ? rear-.097 : L-.181
    const y = estate ? roof+.027 : tail+(rally || index===8 ? .347 : index===0 ? .242 : .105)
    const wing = (u: number, v: number) => p(u*(W-.023), y-.042*u*u + .038*v, z+.116*u*u+.236*(v-.5))
    for (const s of sides) {
      shell.line(carbon,[p(s*.514,estate ? roof-.091 : tail-.035,z-.087),wing(s*.53,.5).add(p(0,-.014,0))],.031)
      const cap = (x: number) => [p(x,y-.078,z-.042),p(x,y+.046,z+.075),p(x,y+.059,z+.269),p(x,y-.067,z+.217)]
      shell.solid(carbon,cap(s*(W-.022)),cap(s*(W-.007)))
    }
    for (const v of [0,1]) shell.patch(carbon,n,1,(u,t) => wing(2*u-1,v).add(p(0,-.029*t,0)))
    for (const t of [0,1]) shell.patch(carbon,n,1,(u,v) => wing(2*u-1,v).add(p(0,-.029*t,0)))
  }

  // One rim assembly is instanced on the four articulated hubs. Axial
  // cross-sections give the sidewall and bead a real, rounded silhouette.
  const track = W - .159
  const wheel = new Coachwork()
  const assembly = new T.Group()
  const rim = r*(retro || rally ? .694 : .774)
  const spokes = [5,6,8,5,5,10,6,7,5,8,6][index]
  const radial = (x: number, radius: number, angle: number) => p(x,radius*cos(angle),radius*sin(angle))
  const lathe = (mat: Finish, profile: number[][]) =>
    wheel.grid(mat,profile.map(([x,radius]) => sample(hero ? 48 : 20, u => radial(x,radius,2*PI*u))))
  if (!low) {
    lathe(rubber,[[-.136,0],[-.136,r-.03],[-.115,r],[.096,r],[.122,r-.011],[.132,r-.034],[.135,rim],[.125,rim-.014]])
    lathe(voids,[[.117,rim],[.017,rim],[.017,0]])
    lathe(gunmetal,[[.127,rim+.005],[.141,rim-.006],[.136,rim-.021],[.064,rim-.029]])
    lathe(retro ? alloy : gunmetal,[[.146,rim-.003],[.146,rim-.011]])
    lathe(gunmetal,[[.068,0],[.068,rim*.81]])
    lathe(carbon,[[.142,0],[.142,.07],[.082,.075]])
    for (let i=0;i<spokes;i++) {
      const angle = i * 2*PI / spokes
      for (const fork of (trim && hero && !rally ? sides : [0])) {
        const blade = (x: number) => [
          radial(.127+x,.044,angle-.378),
          radial(.143+x,rim-.013,angle+fork*.199-.074),
          radial(.143+x,rim-.013,angle+fork*.199+.074),
          radial(.127+x,.044,angle+.378),
        ]
        wheel.solid(retro || rally ? alloy : gunmetal,blade(0),blade(-.036))
        if (hero) wheel.line(alloy,blade(.002).slice(0,2),.0027,3)
      }
    }
    if (hero) {
      lathe(alloy,[[.145,.032],[.145,.023]])
      lathe(rubber,[[.136,rim+.017],[.138,rim+.021],[.134,rim+.025]])
      for(let i=0;i<5;i++) {
        const point = radial(.143,.047,i*2*PI/5)
        wheel.box(alloy,point,.014,.013,.013)
      }
      for (let i=0;i<24;i++) {
        const point = radial(.069,rim*.7,i*2*PI/24)
        wheel.box(voids,point,.004,.015,.015)
      }
    }
    wheel.build(assembly)
  }
  for (const s of sides) for (const a of sides) {
    const pos = p(track*s,r,a*axle)
    if (low) {
      shell.grid(rubber,[[-.127,0],[-.127,r],[.132,r],[.132,.204]].map(([x,rad]) =>
        sample(10, t => radial(s*x,rad,2*PI*t).add(pos))))
      shell.patch(gunmetal,10,1,(u,v) => radial(s*.132,v*.204,2*PI*u).add(pos))
      continue
    }
    const pivot = new T.Group()
    pivot.position.copy(pos)
    pivot.scale.x = s
    pivot.add(assembly.clone())
    if (hero) shell.box(accent,p(s*(track+.084),r,a*axle+rim*.614),.038,.159,.076)
    car.wheels.push(pivot)
    car.add(pivot)
  }
  shell.build(car)
  if (!low) {
    const flames = new Coachwork()
    const spark = lit(0xa1ebff), jet = lit(0x4184ff)
    for (const s of sides) {
      for (const size of [1,.63]) flames.patch(size===1 ? jet : spark,10,1,(u,v) =>
        p(s*exhaustX+cos(2*PI*u)*.123*(1-v)*size, .07*sin(2*PI*u)*(1-v)*size, -.05+size*.73*v))
    }
    car.plumes.position.set(0,sill+.052,L+.012)
    car.plumes.visible = false
    flames.build(car.plumes)
    car.add(car.plumes)
  }
  return car
}
