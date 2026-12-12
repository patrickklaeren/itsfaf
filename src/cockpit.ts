import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CARS, type Driver } from './game.ts'
import { Instruments, dashStyle } from './instruments.ts'

const { PI, sin, cos, abs, max, min } = Math
const { lerp, damp } = T.MathUtils
const signs = [-1, 1]
type Vector = T.Vector3
const point = (x:number,y:number,z:number) => new T.Vector3(x,y,z)

// Batch fixed shapes by finish. The wheel rotates independently of its
// paddles and the binnacle, so each gets its own local coordinate system.
class Parts {
  meshes = new Map<T.Material,T.BufferGeometry[]>()

  add(mat:T.Material, shape:T.BufferGeometry, x=0,y=0,z=0, rx=0,ry=0,rz=0) {
    shape.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    const list = this.meshes.get(mat) ?? []
    list.push(shape)
    this.meshes.set(mat,list)
  }

  surface(mat:T.Material, uSteps:number, vSteps:number, fn:(u:number,v:number)=>Vector) {
    this.add(mat,new ParametricGeometry((u,v,out)=>out.copy(fn(u,v)),uSteps,vSteps))
  }

  block(mat:T.Material, x:number,y:number,z:number, w:number,h:number,d:number, bevel=0, rz=0) {
    this.add(mat,bevel ? new RoundedBoxGeometry(w,h,d,1,bevel) : new T.BoxGeometry(w,h,d),x,y,z,0,0,rz)
  }

  edge(mat:T.Material, radius:number, points:Vector[], steps=12, sections=6) {
    this.add(mat,new T.TubeGeometry(new T.CatmullRomCurve3(points),steps,radius,sections))
  }

  disc(mat:T.Material, x:number,y:number,z:number, radius:number,depth:number, sides=32) {
    this.add(mat,new T.CylinderGeometry(radius,radius,depth,sides),x,y,z,PI/2)
  }

  ring(mat:T.Material,x:number,y:number,z:number,r:number,thick:number) {
    this.add(mat,new T.TorusGeometry(r,thick,6,40),x,y,z)
  }

  display(map:T.Texture, width:number, height:number, z:number) {
    this.add(new T.MeshBasicMaterial({ map, toneMapped:false }),new T.PlaneGeometry(width,height),0,0,z)
  }

  build(parent:T.Object3D) {
    for(const [mat,geos] of this.meshes) {
      const geom = geos.length===1 ? geos[0] : mergeGeometries(geos.map(g => g.index ? g.toNonIndexed() : g))
      parent.add(new T.Mesh(geom,mat))
    }
  }
}

const coat = (color:T.ColorRepresentation,roughness:number,metalness=0) =>
  new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})
const lit = (color:T.ColorRepresentation) => new T.MeshBasicMaterial({color,side:T.DoubleSide,toneMapped:false})

function finishes(index:number) {
  const color = CARS[index].color
  const style = dashStyle(index)
  const classic = index===9, rally = style==='rally'
  const texture = document.createElement('canvas')
  texture.width=texture.height=96
  const c=texture.getContext('2d')!
  c.fillStyle='#fafafa'
  c.fillRect(0,0,96,96)
  for(let i=0;i<8;i++) for (let j=0;j<8;j++) {
    const x=(j%2)*6+12*i, y=6+12*j
    c.fillStyle='#ffffff'
    c.beginPath()
    c.arc(x,y+1.5,3,0,PI*2)
    c.fill()
    c.fillStyle='#545454'
    c.beginPath()
    c.arc(x,y,2.5,0,PI*2)
    c.fill()
  }
  const grain = new T.CanvasTexture(texture)
  grain.wrapS=grain.wrapT=T.RepeatWrapping
  grain.repeat.set(30,3.3)
  grain.anisotropy=4
  const leather=coat(classic ? 0x663323 : 0x292733,.58,.035)
  leather.map=grain
  return {
    style,
    trim:coat(classic ? 0x9b5229 : style==='touring' ? 0xb7ac9e : style==='analogue' ? 0x676367 : 0x333545,.374,.23),
    console:coat(classic ? 0x3c2622 : 0x171923,.67,.04),
    upper:coat(classic ? 0x402924 : style==='rally' ? 0x14171c : style==='touring' ? 0x2d313b : 0x242634,.65,.06),
    rim:coat(classic ? 0x81452c : 0x1a1c24,classic ? .27 : .47,.09),
    alloy:coat(0x99a4b6,.28,.77),
    graphite:coat(0x393d4a,.33,.6),
    blackout:coat(0x07080e,.8),
    accent:coat(rally ? 0x2369ff : color,.29,.31),
    marker:lit(rally || index===6 ? '#f5f5fc' : '#ffe337'),
    body:coat(color,.225,.38),
    white:lit(0xd5dce3),
    leather,
    grain,
  }
}
type Palette = ReturnType<typeof finishes>

// Rounded grips rise behind the thumbs. The front and rear surfaces of the
// rim stay continuous as the lower arc flattens on the track models.
function steeringWheel(index:number, m:Palette, rotor:T.Group) {
  const a=new Parts()
  const flat = [0,4,5,8].includes(index)
  const classic=m.style==='analogue'
  const yoke=m.style==='prototype'
  const rally=m.style==='rally'
  const compact=m.style==='compact'
  const touring=m.style==='touring'
  const rimPoint = (t:number,v:number,pad=0) => {
    const angle=2*PI*t
    const u=sin(angle), w=cos(angle)
    const thumb = max(0,1-((w-.275)/.205)**2)
    const grip = (classic ? .013 : compact ? .015 : rally ? .019 : .017)+.003*u*u+.004*thumb
    const r = .163+(grip+pad)*cos(v*2*PI)
    if(yoke) {
      const handle=(index===4 ? .148 : .158)+.011*w-(index===4 ? .025 : .006)*w*w
      return point(Math.sign(u)*(handle+cos(v*2*PI)*grip+pad),.153*w,
        (grip+pad)*sin(v*2*PI)+.014*w)
    }
    const y = flat && w < -.712 ? -.712+.57*(w+.712) : w
    return point(u*r, y*r, (grip+pad)*sin(v*2*PI)+.004*thumb)
  }
  const wrap=(mat:T.Material,t1:number,t2:number,pad:number) =>
    a.surface(mat,max(2,Math.ceil((t2-t1)*128)),16,(u,v)=>rimPoint(lerp(t1,t2,u),v,pad))
  if(yoke) {
    // Split yoke with an exposed lower bridge and open sightline to the dash.
    for (const s of signs) {
      const grip=(t:number,v:number,pad=0)=>rimPoint(s*t,v,pad)
      a.surface(m.leather,28,16,(u,v)=>grip(lerp(.124,.371,u),v))
      for(const end of [.124,.371]) {
        const mid=grip(end,0).lerp(grip(end,.5),.5)
        a.surface(m.graphite,16,1,(u,v)=>grip(end,u).lerp(mid,v))
        a.surface(m.accent,4,16,(u,v)=>grip(end+(end<.25?1:-1)*(.004+u*.013),v,.001))
      }
      a.edge(m.graphite,.017,[grip(.363,.59),point(s*.12,-.117,.003),point(s*.065,-.128,0),point(0,-.133,0)])
      a.block(m.rim,s*.115,-.027,.014,.067,.079,.041,.014,-s*.219)
      a.block(m.graphite,s*.111,-.026,.036,.055,.064,.012,.005,-s*.219)
      a.disc(m.accent,s*.122,-.013,.045,.01,.01)
      a.disc(m.alloy,s*.103,-.039,.045,.012,.01,10)
      a.block(m.blackout,s*.103,-.035,.051,.002,.009,.002)
    }
  } else {
    a.surface(classic && index===9 ? m.rim : m.leather,128,16,(u,v)=>rimPoint(u,v))
  }
  if(!classic && !yoke) {
    wrap(m.rim,-.158,.158,.0007)
    wrap(m.rim,.337,.663,.0007)
    if(!touring) wrap(m.marker,-.011,.011,.00135)
    for(const s of signs) {
      if(rally) wrap(m.accent,s*.017-.0035,s*.017+.0035,.0011)
      wrap(touring ? m.trim : m.accent,s*.152-.0035,s*.152+.0035,.0011)
      wrap(touring ? m.trim : m.accent,s*.34-.0035,s*.34+.0035,.0011)
    }
  }
  if(!yoke && !classic) for (let j=0;j<90;j++) {
    const t=j/90
    a.surface(m.accent,1,1,(u,v)=>rimPoint(t+.007*u,.377+.013*v,.0016))
  }

  const center=classic ? .042 : .052
  for (const s of signs) {
    const spoke = (u:number,v:number) => point(
      s*lerp(.028,.157,u), lerp(-.033,-.051,u)+v*lerp(.052,.032,u),lerp(.015,-.002,u))
    a.surface(classic || compact ? m.alloy : m.graphite,6,2,spoke)
    a.surface(m.alloy,6,1,(u,v)=>spoke(u,.094*v).add(point(0,0,.0008)))
    if (rally || compact) {
      a.disc(rally ? m.graphite : m.rim,s*.101,-.018,.013,.031,.017)
      a.ring(rally ? m.alloy : m.body,s*.101,-.018,.026,.024,.003)
      a.disc(rally && s>0 ? m.marker : m.accent,s*.101,-.018,.029,.013,.006)
    } else if(classic) {
      for (let k=0;k<3;k++) a.disc(m.blackout,s*(.067+.03*k),-.015-.005*k,.017,.009,.003)
    } else if(!yoke) {
      a.block(m.rim,s*.092,-.018,.009,.097,.036,.023,.005,-s*.174)
      for(const i of [0,1,2]) {
        const x=s*(.069+i*.024), y=-.014-i*.0042
        a.block(m.graphite,x,y,.022,.019,.021,.009,.002,-s*.174)
        a.block(i===0 ? m.accent : m.alloy,x,y,.027,.012,.0023,.003,0,-s*.174)
        if (i===0 || i===2 && s>0) a.block(i===0 ? m.accent : m.alloy,x,y,.027,.0023,.012,.003,0,-s*.174)
      }
    }
    if(!compact) {
      a.block(m.graphite,s*.027,-.088,-.003,.024,.139,.018,.003,s*.132)
      a.block(touring ? m.alloy : m.accent,s*.03,-.084,.009,.005,.119,.003,0,s*.132)
    }
  }
  if(yoke || touring) {
    const w=touring ? .171 : .159
    a.block(touring ? m.trim : m.graphite,0,-.008,.024,w,.095,.028,.013)
    a.block(m.console,0,-.008,.038,w-.013,.084,.023,.011)
    for(const s of signs) a.surface(touring ? m.alloy : m.accent,1,1,(u,v) =>
      point(s*(.031-.013*v)*u,.022*u-.017+.009*v,.051))
  } else {
    a.disc(m.graphite,0,0,.008,center+.006,.043)
    a.ring(classic || compact ? m.alloy : m.rim,0,0,.028,center,.005)
    a.disc(compact ? m.body : m.console,0,0,.032,center-.002,.014)
    a.ring(m.alloy,0,0,.041,center-.005,.0013)
    if(!compact) for (let i=0; i<6;i++) {
      const angle=2*PI*i/6
      const x=sin(angle)*(center-.012), y=cos(angle)*(center-.012)
      a.disc(m.alloy,x,y,.041,.0036,.002,6)
      a.disc(m.blackout,x,y,.042,.0019,.002,6)
    }
    for(const s of signs) a.surface(compact ? m.blackout : classic ? m.alloy : m.accent,1,1,
      (u,v) => point(s*(.026-.011*v)*u,.022*u-.009+.009*v,.042))
  }
  a.build(rotor)
}

function dashboard(index:number, m:Palette, parent:T.Group) {
  const a = new Parts()
  const fastback = m.style==='prototype'
  const deck = (u:number,v:number) => {
    const x=lerp(-1.85,1.85,u)
    const arch = Math.exp(-((x/.265)**4))
    const top = m.style==='analogue' ? -.2 : m.style==='compact' ? -.235 : -.214
    const slope=fastback ? .044*abs(x+.345) : .017*(x+.342)**2
    return point(x,lerp(-.169,top,v*v)-slope+.027*arch*v,-1.244+.419*v+.079*(x+.342)**2)
  }
  a.surface(m.upper,56,10,deck)
  const fascia = (u:number,v:number) => deck(u,1).add(point(0,-v*.371,.055*v+.043*sin(PI*v)))
  a.surface(m.console,56,8,fascia)
  const strip = m.style==='compact' ? m.body : m.style==='analogue' || m.style==='touring' ? m.trim : m.graphite
  for(const [v,mat,size] of [[.051,strip,.224],[.063,m.style==='analogue' ? m.alloy : m.accent,.024],[.237,m.blackout,.017]] as const) {
    a.surface(mat,64,2,(u,t) => fascia(u,v+t*size).add(point(0,0,.009)))
  }
  a.surface(m.alloy,64,1,(u,t)=>fascia(u,.271+t*.009).add(point(0,0,.01)))
  a.surface(m.blackout,64,1,(u,t)=>deck(u,.32+t*.12).add(point(0,.001,0)))
  // Two shallow bonnet creases give a real sightline to the front corners.
  const hood = (u:number,v:number) => {
    const x=lerp(-1.2,1.2,u)
    const flare=Math.exp(-(((abs(x)-.75)/.114)**2))
    return point(x-.345,-.168-.112*v-.015*x*x+.022*flare,-1.21-v*1.029)
  }
  a.surface(m.body,48,6,hood)
  for(const s of signs) {
    a.surface(m.blackout,1,8,(u,v)=>hood(.5+s*(.252+u*.002-.01*v),v).add(point(0,.002,0)))
    a.edge(m.blackout,.008,[point(s*.079-.345,-.159,-1.2),point(s*.31-.345,-.174,-1.21),point(s*.773-.345,-.176,-1.18)])
    for(let i=0;i<15;i++) {
      const u=.5+s*(.071+.008*i)
      a.surface(m.graphite,1,1,(t,v)=>deck(u+t*.001,v*.118+.322).add(point(0,.005,0)))
    }
    if (index===3 || index===5 || index===9) {
      a.surface(m.graphite,2,4,(t,v)=>hood(.5+s*(.018+.063*t),v).add(point(0,.001,0)))
    }
  }

  // Circular air outlets and recessed louvers flank the instrument pod.
  const vent = (x:number,y:number,z:number,r:number) => {
    if (fastback || index===2 || index===7) {
      a.block(m.graphite,x,y,z,r*2.46,r*1.66,.035,.014)
      a.block(m.accent,x,y,z+.019,r*2.38,r*1.58,.012,.005)
      a.block(m.blackout,x,y,z+.028,r*2.3,r*1.52,.014,.006)
      for(let i=-2;i<=2;i++) a.block(m.graphite,x,y+i*.015,z+.036,r*2.06,.005,.014)
      a.block(m.alloy,x,y,z+.041,r*.75,.009,.015,.002)
      return
    }
    a.disc(m.blackout,x,y,z,r,.023)
    a.ring(m.graphite,x,y,z+.011,r,.007)
    a.ring(m.alloy,x,y,z+.017,r,.0023)
    a.ring(m.accent,x,y,z+.01,r-.006,.0016)
    for(let i=-3;i<=3;i++) {
      const h=r*i*.225
      a.block(m.graphite,x,y+h,z+.013,Math.sqrt(r*r-h*h)*1.77,.004,.012)
    }
    a.block(m.alloy,x,y,z+.024,r*.76,.008,.01,.003)
  }
  vent(.253,-.274,-.731,.055)
  vent(-.779,-.271,-.729,.051)
  // The centre stack follows the car's centreline, left of the driver.
  if(m.style==='rally') {
    a.edge(m.accent,.017,[point(-1.49,-.165,-.949),point(-.614,-.179,-.937),point(-.126,-.165,-.961)])
    a.block(m.blackout,-.394,-.188,-.783,.286,.058,.083,.007)
    for(let i=0;i<6;i++) {
      const x=-.496+i*.041
      a.ring(m.alloy,x,-.185,-.737,.015,.002)
      a.disc(i%2 ? m.accent : m.marker,x,-.185,-.731,.01,.011)
    }
  } else if (m.style==='compact' || m.style==='analogue') {
    for(const x of [-.336,-.448]) vent(x,-.187,-.791,.034)
  } else {
    for(const x of [-.328,-.454]) {
      a.block(m.blackout,x,-.198,-.767,.116,.037,.033,.006)
      for(const i of [-1,0,1]) a.block(m.graphite,x,-.198+i*.009,-.749,.102,.004,.012)
      a.block(m.alloy,x,-.198,-.739,.034,.006,.006)
    }
  }
  // Passenger glovebox with inset latch and a metal rail running to the vents.
  a.block(m.blackout,-.771,-.36,-.726,.479,.137,.06,.015)
  a.block(m.console,-.771,-.362,-.716,.466,.131,.06,.014)
  a.block(m.graphite,-.643,-.316,-.68,.138,.03,.009,.004)
  a.block(m.alloy,-.643,-.314,-.673,.108,.01,.008,.003)
  for(let i=0;i<3;i++) a.block(m.alloy,-.645+i*.019,-.263,-.73,.011,.036,.016,0,-.35)
  a.block(m.graphite,.261,-.349,-.696,.104,.052,.048,.009)
  a.disc(m.blackout,.259,-.346,-.665,.028,.022)
  a.ring(m.alloy,.259,-.346,-.65,.026,.003)
  a.disc(m.accent,.259,-.346,-.65,.021,.006)
  if(fastback) {
    a.edge(m.accent,.004,[point(-.899,-.217,-.76),point(-.64,-.19,-.9),point(-.215,-.191,-.798)])
  }
  a.build(parent)
}

function displays(m:Palette, parent:T.Group, instruments:Instruments) {
  const cluster=new T.Group()
  cluster.position.set(0,-.203,-.735)
  cluster.rotation.x=-.181
  const a=new Parts()
  const pod=m.style==='analogue' || m.style==='compact'
  const wide=m.style==='prototype' || m.style==='touring'
  const width=wide ? .455 : .408
  a.block(m.console,0,0,-.049,width,.184,.14,pod ? .057 : .016)
  a.block(m.graphite,0,0,.019,wide ? .427 : .35,.145,.015,.006)
  a.block(m.blackout,0,0,.024,wide ? .416 : .343,.138,.012,.005)
  a.display(instruments.gauges.map,.315,.124,.032)
  if (pod) {
    for (const n of [0,-1,1]) {
      const x=n*(m.style==='compact' ? .094 : .092)
      const r=n ? (m.style==='compact' ? .031 : .038) : (m.style==='compact' ? .055 : .05)
      a.ring(m.graphite,x,n?0:.007,.035,r+.002,.005)
      a.ring(m.style==='compact' ? m.body : m.alloy,x,n?0:.007,.039,r,.002)
    }
  }
  // A projecting curved cowl shields the displays from direct sun.
  const brow = (u:number,v:number) => {
    const t=u*2-1
    const h=wide || m.style==='rally' ? .084 : .088-.068*t**8-.012*t*t
    return point((width*.5+.007)*t,h-.017*v,.064-.226*v-.009*t*t)
  }
  a.surface(m.upper,36,8,brow)
  a.surface(m.graphite,36,1,(u,v)=>brow(u,0).add(point(0,-.013*v,0)))
  a.surface(m.accent,36,1,(u,v)=>brow(u,0).add(point(0,-.008-.002*v,.001)))
  if(!pod) for(const s of signs) {
    a.block(m.graphite,s*.141,-.022,.059,.032,.123,.02,.009,-s*.19)
    a.block(m.white,s*.141,.016,.072,.017,.002,.002)
    if (s>0) a.block(m.white,s*.141,.016,.072,.002,.017,.002)
  }
  a.build(cluster)
  parent.add(cluster)

  const headUnit=new T.Group()
  headUnit.rotation.set(-.14,.275,0)
  headUnit.position.set(-.378,-.284,-.73)
  const b=new Parts()
  b.block(m.console,0,0,-.044,.266,.163,.106,pod ? .027 : .009)
  b.block(m.style==='analogue'?m.alloy:m.graphite,0,0,.011,.235,.126,.014,.006)
  b.block(m.blackout,0,0,.017,.229,.121,.012,.005)
  b.display(instruments.navigation.map,.21,.107,.024)
  for (const s of signs) {
    const x=pod?s*.13:s*.104, y=pod?0:-.077
    b.disc(m.graphite,x,y,.013,.015,.024)
    b.ring(m.alloy,x,y,.023,.014,.002)
    b.block(m.white,x,y+.009,.027,.002,.006,.001)
  }
  b.build(headUnit)
  parent.add(headUnit)
}

function windscreen(index:number, m:Palette, parent:T.Group, mirror?:T.Texture) {
  const a=new Parts()
  // Sight lines are expressed as slopes so the corners stay just in view
  // when the player changes aspect ratio or switches to a phone.
  for(const s of signs) {
    const beam=(t:number,offset:number,y=0) => {
      const z=lerp(.615,1.026,t)
      const x = s>0 ? .737-.411*t : -1.1-.163*t
      return point((x+offset)*z,(.542-.761*t+y)*z,-z)
    }
    a.surface(m.blackout,16,1,(u,v)=>beam(u,-.062+v*.128))
    a.surface(m.body,16,4,(u,v)=>beam(u,-.068+v*.045).add(point(0,0,.006+.006*sin(PI*v))))
    a.surface(m.upper,16,8,(u,v)=>beam(u,-.056+v*.103).add(point(0,0,.016+.011*sin(PI*v))))
    a.surface(m.graphite,16,1,(u,v)=>beam(u,.009+v*.003).add(point(0,0,.034)))
    if(m.style==='rally') a.edge(m.accent,.025,[beam(.03,-.067),beam(.43,-.079),beam(.91,-.084)])
  }
  const rail=(u:number,v:number) => {
    const t=u*2-1
    return point(.856*t-.147,.292-.043*t*t+.158*v,-.638+.037*t*t+.092*v)
  }
  a.surface(m.blackout,22,3,rail)
  a.surface(m.upper,22,6,(u,v)=>rail(u,.06+.94*v).add(point(0,0,.023)))
  a.surface(m.graphite,22,1,(u,v)=>rail(u,.02*v).add(point(0,0,.003)))
  if(index===6) a.surface(m.body,22,1,(u,v)=>rail(u,.128+.081*v).add(point(0,0,.038)))

  // The driver's door sweeps from the base of the near A-pillar towards
  // the eye. A crop of the live rear camera fills the outboard mirror.
  const sill=(u:number,v:number) => {
    const z = lerp(.923,.397,u)
    return point(.387-.047*u-.045*sin(PI*v),-.107-.012*u-.389*v,-z)
  }
  a.surface(m.upper,22,14,sill)
  for(const [v,h,mat] of [[0,.041,m.blackout],[.084,.036,m.body],[.276,.068,m.trim],[.373,.018,m.alloy]] as const) {
    a.surface(mat,22,4,(u,t)=>sill(u,v+t*h).add(point(-.004,0,0)))
  }
  if (mirror) {
    const outer=(u:number,v:number,scale:number,offset:number) => {
      const x=u*2-1, y=v*2-1
      return point(.521+.066*x*scale,-.044+.033*y*(1-.171*x**6)*scale+.007*x,-.964+offset+.008*x)
    }
    a.edge(m.blackout,.014,[point(.37,-.14,-.91),point(.448,-.106,-.952),point(.522,-.06,-1.006)])
    a.surface(m.body,16,3,(u,v)=>outer(u,v,1.34,0))
    a.surface(m.blackout,16,3,(u,v)=>outer(u,v,1.178,.004))
    const glass = new ParametricGeometry((u,v,out)=>out.copy(outer(u,v,1,.008)),16,3)
    const uv = glass.getAttribute('uv')
    for (let i=0;i<uv.count;i++) uv.setX(i,.526+.474*uv.getX(i))
    a.add(new T.MeshBasicMaterial({map:mirror,toneMapped:false,side:T.DoubleSide}),glass)
  }
  a.build(parent)
}

function rearview(m:Palette, mirror:T.Texture, parent:T.Group) {
  const parts = new Parts()
  parts.block(m.console,0,.087,-.028,.03,.123,.041,.01)
  parts.block(m.blackout,0,.129,-.037,.067,.046,.048,.014)
  parts.block(m.blackout,0,0,-.028,.381,.115,.056,.021)
  parts.block(m.graphite,0,0,.003,.364,.101,.011,.005)
  parts.block(m.blackout,0,0,.008,.36,.098,.008,.003)
  parts.display(mirror,.344,.086,.014)
  parts.block(m.console,0,-.057,-.015,.051,.017,.036,.005)
  parts.build(parent)
}

export class Cockpit {
  scene=new T.Scene()
  camera=new T.PerspectiveCamera(53.13,1,.02,4)
  private frame=new T.Group()
  private cabin=new T.Group()
  private rotor=new T.Group()
  private rear=new T.Group()
  private instruments=new Instruments()
  private materials:Palette
  private dive=0

  constructor(index:number, environment:T.Texture, mirror?:T.Texture) {
    this.scene.environment=environment
    this.scene.environmentIntensity=.64
    const ambient=new T.HemisphereLight(0xffded4,0x6877ac,.72)
    const sunset=new T.DirectionalLight(0xffad69,2.65)
    sunset.position.set(1.44,1.46,-2.4)
    const fill=new T.DirectionalLight(0xbbcaff,.78)
    fill.position.set(-.35,.22,1)
    this.scene.add(ambient,sunset,fill)

    const m=this.materials=finishes(index)
    const column=new T.Group()
    column.position.set(0,-.244,-.58)
    column.rotation.x=-.255
    column.add(this.rotor)
    steeringWheel(index,m,this.rotor)
    windscreen(index,m,this.frame,mirror)
    dashboard(index,m,this.cabin)
    displays(m,this.cabin,this.instruments)
    if(mirror) rearview(m,mirror,this.rear)
    this.cabin.add(column)
    this.scene.add(this.frame,this.cabin,this.rear)
  }

  update(driver:Driver, dt:number, aspect:number, braking:boolean) {
    this.instruments.update(driver,braking)
    const lock = this.materials.style==='prototype' ? .49 : .65
    this.rotor.rotation.z=damp(this.rotor.rotation.z,-driver.steer*lock,23,dt)
    this.frame.scale.x=aspect/1.778
    this.rear.position.set(-.291*aspect,.354,-1)
    this.rear.rotation.set(.035,.102,.012)
    this.rear.scale.setScalar(min(.952,aspect*1.13))
    this.dive=damp(this.dive,braking && driver.speed>1 ? 1 : 0,9,dt)
    const speed=min(1,driver.speed/92)
    const texture=sin(driver.distance*.965)*.00042 + sin(driver.distance*.367)*.00073
    this.camera.position.set(-driver.steer*.009,texture*speed-.003*this.dive,-.008*this.dive)
    const fit=min(1,aspect*.91)
    this.cabin.scale.set(fit,min(1,fit+.07),1)
    this.cabin.position.y=-.193*(1-this.cabin.scale.y)
    // Keep driver, hub and gauges coaxial. Shift the projection left so
    // the passenger side remains visible without yawing the instruments.
    this.camera.setViewOffset(aspect,1,-.137*aspect,0,aspect,1)
  }

  dispose() {
    this.instruments.dispose()
    this.materials.grain.dispose()
    const mats=new Set<T.Material>()
    this.scene.traverse(obj=>{
      if(obj instanceof T.Mesh) {
        obj.geometry.dispose()
        mats.add(obj.material)
      }
    })
    mats.forEach(m=>m.dispose())
  }
}
