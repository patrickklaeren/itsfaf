import { CARS, type Car, type Driver } from './game.ts'

// Cylinder count shapes the exhaust note. The cockpit tachometer and sound
// synthesizer both use this gearbox, including the overspeed range on boost.
export const engines = {
  coupe:    { cylinders: 6,  idle: 880,  redline: 8100, turbo: .85, roughness: .24 },
  hatch:    { cylinders: 3,  idle: 920,  redline: 7300, turbo: 1,   roughness: .34 },
  sedan:    { cylinders: 6,  idle: 730,  redline: 6900, turbo: .58, roughness: .16 },
  muscle:   { cylinders: 8,  idle: 750,  redline: 6500, turbo: 0,   roughness: .72 },
  super:    { cylinders: 10, idle: 1020, redline: 9300, turbo: 0,   roughness: .13 },
  rally:    { cylinders: 4,  idle: 980,  redline: 7900, turbo: .98, roughness: .61 },
  roadster: { cylinders: 4,  idle: 900,  redline: 8750, turbo: 0,   roughness: .18 },
  wagon:    { cylinders: 5,  idle: 810,  redline: 7150, turbo: .75, roughness: .4 },
  hyper:    { cylinders: 12, idle: 1050, redline: 8900, turbo: .68, roughness: .11 },
  classic:  { cylinders: 8,  idle: 700,  redline: 6000, turbo: 0,   roughness: .89 },
} satisfies Record<Car['body'], { cylinders: number, idle: number, redline: number, turbo: number, roughness: number }>

const shiftSpeeds = [.196, .319, .453, .616, .796, 1]

export function engineReading(driver: Driver) {
  const car = CARS[driver.car]
  const { redline, idle } = engines[car.body]
  const fraction = driver.speed * 3.6 / car.topSpeed
  let index = 0
  while (index < shiftSpeeds.length - 1 && fraction > shiftSpeeds[index]) index++
  const revs = Math.min(1.12, fraction / shiftSpeeds[index])
  const rpm = Math.round(idle + (redline - idle) * revs)
  return { gear: index + 1, rpm, redline }
}
