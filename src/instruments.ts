import * as T from 'three'
import { CARS, rampX, type Driver } from './game.ts'
import { engineReading } from './engine.ts'
import { roadX } from './course.ts'

// Screens are mounted as actual dashboard surfaces. Generate mipmaps only
// for static textures; the instruments change as often as the engine note.
class Display {
  canvas = document.createElement('canvas')
  ctx = this.canvas.getContext('2d')!
  map: T.CanvasTexture

  constructor(width: number, height: number) {
    this.canvas.width = width
    this.canvas.height = height
    this.map = new T.CanvasTexture(this.canvas)
    this.map.colorSpace = T.SRGBColorSpace
    this.map.generateMipmaps = false
    this.map.minFilter = T.LinearFilter
  }

  label(value: string | number, x: number, y: number, size: number, color = '#fcfdff', bold = true, width=760) {
    this.ctx.font = bold ? 'italic 800 '+size+'px "Barlow Condensed", sans-serif' : '700 '+size+'px Barlow, sans-serif'
    this.ctx.textAlign = 'center'
    this.ctx.textBaseline = 'middle'
    this.ctx.fillStyle = color
    this.ctx.fillText(String(value),x,y,width)
  }

  box(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color
    this.ctx.fillRect(x,y,w,h)
  }
}

const { sin, cos, PI, round, max, ceil } = Math

// Each interior uses matching physical trim, binnacle and gauge artwork.
export function dashStyle(index:number) {
  switch(CARS[index].body) {
    case 'classic': case 'muscle': return 'analogue'
    case 'hyper': case 'super': return 'prototype'
    case 'rally': return 'rally'
    case 'hatch': case 'roadster': return 'compact'
    case 'sedan': case 'wagon': return 'touring'
    default: return 'sport'
  }
}

export class Instruments {
  gauges = new Display(768,304)
  navigation = new Display(480,244)
  private lastSpeed = ''
  private lastMap = -1

  update(d: Driver, braking: boolean) {
    const { gear, rpm, redline } = engineReading(d)
    const speed = round(d.speed*3.6)
    const display = [speed, round(rpm/50), gear, d.active>0, braking].join()
    const route = Math.floor(d.distance / 10)
    if (route!==this.lastMap) {
      this.drawNavigation(d)
      this.lastMap = route
    }
    if (display===this.lastSpeed) return
    this.lastSpeed = display
    const dial = this.gauges
    const accent = d.active>0 ? '#89f2ff' : '#ffdf26'
    const warn = '#ff4e3a'
    const dim = '#95a9c0'
    const car = CARS[d.car]
    const style=dashStyle(d.car)
    dial.box(0,0,768,304,'#060914')
    if (style==='analogue') this.drawAnalogue(d,rpm,redline,gear)
    else if(style==='rally' || style==='prototype') this.drawRace(d,rpm,redline,gear)
    else if(style==='compact' || style==='touring') this.drawDigital(d,rpm,redline,gear)
    else this.drawSport(d,rpm,redline,gear)
    if(style!=='analogue') dial.box(34,255,700,2,'#303d50')
    dial.label(braking ? 'BRAKE' : d.active > 0 ? car.ability.toUpperCase() : 'SPORT',164,280,27,braking ? warn : accent)
    dial.label(car.name.toUpperCase(),622,280,28,dim)
    this.gauges.map.needsUpdate=true
  }

  private drawAnalogue(d:Driver,rpm:number,redline:number,gear:number) {
    const screen=this.gauges, g=screen.ctx
    const light=d.car===9
    const face=light ? '#ffedbc' : '#16161a', ink=light ? '#252525' : '#ffdeb7'
    const red = light ? '#b72f0f' : '#ff5132'
    const gauge=(x:number,y:number,r:number,limit:number,step:number,value:number,unit:string) => {
      const angle=(n:number)=>PI*(.72+1.56*n/limit)
      g.save()
      g.translate(x,y)
      g.beginPath()
      g.fillStyle=face
      g.arc(0,0,r,0,2*PI)
      g.fill()
      for(let i=0;i<=limit/step*2;i++) {
        const t=angle(i*.5*step)
        const major=i%2===0
        g.lineWidth=major ? 4 : 2
        g.strokeStyle=i>limit/step*1.6 ? red : ink
        g.beginPath()
        g.moveTo(.94*r*cos(t),.94*r*sin(t))
        g.lineTo((major ? .79 : .86)*r*cos(t),(major ? .79 : .86)*r*sin(t))
        g.stroke()
        if (major) screen.label(i/2*step,r*.657*cos(t),r*.657*sin(t),r*.173,ink,false)
      }
      g.save()
      g.rotate(angle(Math.min(limit,value)))
      g.fillStyle=red
      g.beginPath()
      g.moveTo(-r*.165,6)
      g.lineTo(r*.927,0)
      g.lineTo(-r*.165,-6)
      g.fill()
      g.restore()
      screen.label(unit,0,r*.55,r*.18,ink,false)
      g.restore()
    }
    const speed=round(d.speed*3.6)
    gauge(160,151,88,ceil(redline/1000)+1,1,rpm/1000,'×1000')
    gauge(384,131,115,400,50,speed,'KM/H')
    gauge(608,151,88,6,1,speed ? gear : 0,'GEAR')
    screen.box(310,92,148,82,'#161616')
    screen.label(speed,384,132,94,'#ffdfa2')
    screen.box(576,118,65,69,'#161616')
    screen.label(speed?gear:'N',608,152,76,'#ffdfa2')
  }

  private drawRace(d:Driver,rpm:number,redline:number,gear:number) {
    const screen=this.gauges,g=screen.ctx
    const rally=d.car===5
    const color=d.active>0 ? '#c0ff23' : rally ? '#ffe928' : CARS[d.car].color
    const bg=rally ? '#0a131f' : '#040617'
    screen.box(0,0,768,304,bg)
    g.save()
    if(!rally) g.transform(1,0,-.27,1,36,0)
    for(let i=0;i<32;i++) {
      const on=rpm/redline >= i*.035
      const h=rally ? 24 : 7+i*.872
      screen.box(138+i*15,55-h,12,h,on ? (i>26 ? '#ff5450' : color) : '#273247')
    }
    g.restore()
    const speed=round(d.speed*3.6)
    screen.box(561,71,105,139,color)
    screen.label(speed ? gear : 'N',613,140,124,bg)
    screen.label(speed,384,121,150)
    screen.label('KM/H',384,195,27,color,false)
    screen.label(round(rpm/10)*10,165,124,61,color)
    screen.label('RPM',165,179,25,'#c8daee',false)
    if(!rally) for(const side of [-1,1]) {
      g.strokeStyle=color
      g.lineWidth=5
      g.beginPath()
      g.moveTo(384+side*253,77)
      g.lineTo(384+side*316,77)
      g.lineTo(384+side*337,228)
      g.lineTo(384+side*208,228)
      g.stroke()
    }
  }

  private drawDigital(d:Driver,rpm:number,redline:number,gear:number) {
    const dial=this.gauges,g=dial.ctx
    const compact=dashStyle(d.car)==='compact'
    const color=d.active>0 ? '#8fefea' : CARS[d.car].color
    const speed=round(d.speed*3.6)
    const center=compact ? 384 : 379
    const arc=(x:number,y:number,r:number,t:number,c:string,w:number) => {
      g.beginPath()
      g.lineWidth=w
      g.strokeStyle=c
      g.arc(x,y,r,PI*.78,PI*(.78+1.44*t))
      g.stroke()
    }
    if (compact) {
      arc(center,147,125,1,'#33444d',19)
      arc(center,147,125,rpm/(redline*1.12),color,19)
      arc(157,148,61,1,color,4)
      arc(611,148,61,1,color,4)
      dial.label('×1000',157,177,20,'#b5bec7',false)
      dial.label((rpm/1000).toFixed(1),157,130,62)
    } else {
      const gradient=g.createLinearGradient(0,21,0,230)
      gradient.addColorStop(0,'#080f22')
      gradient.addColorStop(.8,'#19334d')
      gradient.addColorStop(1,'#06152a')
      g.fillStyle=gradient
      g.fillRect(0,0,768,244)
      for(let j=0;j<2;j++) {
        const x=175+j*420
        arc(x,142,95,1,'#718296',4)
        arc(x,142,88,j===0 ? rpm/(redline*1.12) : gear/6,color,7)
      }
      dial.label('RPM',175,172,23,'#b0cfff',false)
      dial.label(round(rpm/10)*10,175,124,57)
      dial.label('GEAR',594,181,23,'#b0cfff',false)
    }
    dial.label(speed,center,119,compact?124:146,'#f9fbff',true,197)
    dial.label('KM/H',center,193,28,'#e3eaf9',false)
    dial.label(speed ? gear : 'N',compact?611:594,compact?148:128,compact?83:91,color)
  }

  private drawSport(d:Driver,rpm:number,redline:number,gear:number) {
    const dial=this.gauges,g=dial.ctx
    const warn='#ff4e3a',dim='#95a9c0',accent=d.active>0 ? '#89f2ff' : '#ffdf26'
    const car=CARS[d.car],speed=round(d.speed*3.6)

    // Sweep the same model-specific RPM range and shift points as the audio.
    g.save()
    g.translate(52,25)
    g.scale(.842,.842)
    const maxRpm = ceil(redline*1.14/1000)
    const angle = (rev: number) => PI*(.72+1.56*rev/(maxRpm*1000))
    const band = (start:number, end:number, thickness:number, radius:number, color:string) => {
      g.strokeStyle=color
      g.lineWidth=thickness
      g.beginPath()
      g.arc(148,152,radius,angle(start),angle(end))
      g.stroke()
    }
    band(0,redline,15,115,'#26384a')
    band(redline,maxRpm*1000,15,115,'#ac2a24')
    band(0,rpm,15,115,rpm>redline ? warn : car.color)
    for(let i=0;i<=maxRpm*2;i++) {
      const r = i*500, a = angle(r)
      const major = i%2===0
      g.strokeStyle = r>redline ? warn : '#eeeff5'
      g.lineWidth = major ? 4 : 2
      g.beginPath()
      g.moveTo(148+136*cos(a),152+136*sin(a))
      g.lineTo(148+(major?121:128)*cos(a),152+(major?121:128)*sin(a))
      g.stroke()
      if(major) dial.label(i/2,148+88*cos(a),152+88*sin(a),25,r>=redline ? warn : '#ededf6',false)
    }
    const needle = angle(rpm)
    g.save()
    g.translate(148,152)
    g.rotate(needle)
    g.fillStyle=warn
    g.beginPath()
    g.moveTo(-14,7)
    g.lineTo(117,0)
    g.lineTo(-14,-7)
    g.fill()
    g.restore()
    g.fillStyle='#526881'
    g.beginPath()
    g.arc(148,152,12,0,2*PI)
    g.fill()
    dial.label('×1000',148,200,21,dim,false)
    dial.label('RPM',148,225,25,dim,false)
    g.restore()

    for (let i=0;i<12;i++) {
      const color = i<6 ? '#95f5be' : i<10 ? '#ffcd33' : warn
      dial.box(280+i*22,24,17,12,rpm/redline >= .3 + i*.059 ? color : '#263447')
    }
    dial.label(speed,410,118,157)
    dial.label('KM/H',410,197,31,dim,false)
    dial.box(553,54,3,147,'#384350')
    dial.label(speed ? gear : 'N',625,122,125,accent)
    dial.label('GEAR',625,202,29,dim,false)
  }

  private drawNavigation(d: Driver) {
    const screen = this.navigation, g=screen.ctx
    screen.box(0,0,480,244,'#0b1624')
    for(let x=-80;x<=560;x+=43) {
      g.beginPath()
      g.strokeStyle='#182c43'
      g.lineWidth=2
      g.moveTo(x,0)
      g.lineTo(x+105,250)
      g.moveTo(0,x+70)
      g.lineTo(480,x-76)
      g.stroke()
    }
    const road = (s:number) => roadX(s)+rampX(s)
    const px = (s:number) => 132+(road(s)-road(d.distance))*.975
    const py = (s:number) => 176-(s-d.distance)*.31
    const start = max(0,d.distance-280)
    const end = d.distance+620
    g.beginPath()
    g.moveTo(px(start),py(start))
    for(let s=start;s<end;s+=20) g.lineTo(px(s),py(s))
    g.lineTo(px(end),py(end))
    g.strokeStyle='#35445c'
    g.lineWidth=29
    g.stroke()
    g.lineWidth=10
    g.strokeStyle='#ffda28'
    g.stroke()
    g.fillStyle='#fcfcff'
    g.beginPath()
    g.moveTo(132,141)
    g.lineTo(155,193)
    g.lineTo(132,184)
    g.lineTo(109,193)
    g.fill()
    const km = d.distance / 1000
    const accent = dashStyle(d.car)==='analogue' ? '#ffb15d' : '#ffdd38'
    screen.box(236,0,244,244,'#091220')
    screen.label('TRIP  ·  KM',358,40,29,accent,false)
    screen.label((Math.floor(d.distance/10)/100).toFixed(2),358,112,90,'#fff',true,212)
    screen.box(260,171,196,7,'#35445c')
    screen.box(260,171,196*(km%1),7,accent)
    screen.label('NEXT  '+(Math.floor(km)+1)+' KM',358,211,28,'#b1c8de',false,212)
    this.navigation.map.needsUpdate=true
  }

  dispose() {
    this.gauges.map.dispose()
    this.navigation.map.dispose()
  }
}
