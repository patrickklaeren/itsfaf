// Both the browser and the room server run this simulation. Distances are in
// metres, speeds in m/s (except the garage top speed), times in seconds.
export const DT = 1 / 60
const LANES = [-6, -2, 2, 6]
const MERGE_END = 180

export interface Car {
  name: string
  color: string
  body: 'coupe' | 'hatch' | 'sedan' | 'muscle' | 'super' | 'rally' | 'roadster' | 'wagon' | 'hyper' | 'classic'
  topSpeed: number
  acceleration: number
  handling: number
  ability: 'Nitro' | 'Lane lock' | 'Shield' | 'Power shift' | 'Phase' | 'Rally grip' | 'Slingshot' | 'Autopilot' | 'Warp' | 'Air brake'
  description: string
  duration: number
  cooldown: number
}

export const CARS: readonly Car[] = [
  {
    name: 'Vortex GT', color: '#ff6219', body: 'coupe', topSpeed: 322, acceleration: 11, handling: 84,
    ability: 'Nitro', description: 'Double thrust and raise the limit by 60 km/h.', duration: 3, cooldown: 11,
  },
  {
    name: 'Pico R', color: '#89eb35', body: 'hatch', topSpeed: 275, acceleration: 12.5, handling: 100,
    ability: 'Lane lock', description: 'Release steering to snap to the nearest lane.', duration: 8, cooldown: 12,
  },
  {
    name: 'Zenith S', color: '#3da6ff', body: 'sedan', topSpeed: 298, acceleration: 9.5, handling: 78,
    ability: 'Shield', description: 'Absorb a single hit from traffic.', duration: 6, cooldown: 17,
  },
  {
    name: 'Riot V8', color: '#dc293b', body: 'muscle', topSpeed: 331, acceleration: 10.5, handling: 60,
    ability: 'Power shift', description: 'Instantly gain up to 100 km/h.', duration: 2, cooldown: 9,
  },
  {
    name: 'Spectre', color: '#c7b8ff', body: 'super', topSpeed: 342, acceleration: 11.5, handling: 74,
    ability: 'Phase', description: 'Pass straight through oncoming cars.', duration: 2, cooldown: 15,
  },
  {
    name: 'Strata X', color: '#f4f6f8', body: 'rally', topSpeed: 286, acceleration: 13, handling: 94,
    ability: 'Rally grip', description: 'Sharpen steering and strengthen braking.', duration: 5, cooldown: 9,
  },
  {
    name: 'Solstice', color: '#ffe139', body: 'roadster', topSpeed: 306, acceleration: 10, handling: 97,
    ability: 'Slingshot', description: 'Gain 65 km/h with each near miss.', duration: 6, cooldown: 11,
  },
  {
    name: 'Apex RS', color: '#16dab1', body: 'wagon', topSpeed: 290, acceleration: 9, handling: 72,
    ability: 'Autopilot', description: 'Let the car steer around traffic.', duration: 5, cooldown: 16,
  },
  {
    name: 'Nemesis', color: '#fe479d', body: 'hyper', topSpeed: 355, acceleration: 12, handling: 68,
    ability: 'Warp', description: 'Surge to 430 km/h in an instant.', duration: 1.5, cooldown: 14,
  },
  {
    name: 'Comet', color: '#5a62e7', body: 'classic', topSpeed: 310, acceleration: 8, handling: 87,
    ability: 'Air brake', description: 'Cut speed in half, then spring back.', duration: 1.4, cooldown: 7,
  },
]

export interface Input {
  throttle: boolean
  brake: boolean
  steer: number // -1 (left) to +1 (right)
  ability: boolean
}

export interface Driver {
  car: number
  x: number
  distance: number
  speed: number
  peak: number
  steer: number
  elapsed: number
  nearMisses: number
  status: 'racing' | 'crashed'
  active: number
  cooldown: number
  shieldedId?: number
  savedSpeed?: number
}

export function createDriver(car: number): Driver {
  return {
    car, x: rampX(0), distance: 0, speed: 0, peak: 0, steer: 0, elapsed: 0,
    nearMisses: 0, status: 'racing', active: 0, cooldown: 0,
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function smooth(value: number) {
  const t = clamp(value, 0, 1)
  return t * t * (3 - 2 * t)
}

export function rampX(distance: number) {
  return 15 - 9 * smooth(distance / MERGE_END)
}

export function roadEdges(distance: number) {
  const centre = rampX(distance)
  return { left: centre - 2 > 8 ? centre - 2 : -8, right: centre + 2 }
}

export interface Traffic {
  id: number
  x: number
  distance: number
  speed: number
  car: number // 0–9 playable models, 10 is the traffic-only van
}

const ONCOMING_SPEED = 25
const FIRST_ROW = 610
const STAGGER = 6
const CLEARANCE = 3.95
const COLLISION_WIDTH = 1.76
const MIN_GAP = 120
const INTRO_GAP = 180
const BUILDUP_BLOCKS = 16

// Each four-row block has one extended approach for a possible triple.
// The other three spacings start at 180 m and tighten to 120 m. After the
// initial 16 blocks each 540 m section contains four groups.
// Vehicle types, positions, openings and the triple's slot stay seeded.
const BLOCK_LENGTH = 3 * MIN_GAP + INTRO_GAP
function blockStart(block: number) {
  // Closed form of the first n blocks' decreasing extra spacing.
  const n = Math.min(block, BUILDUP_BLOCKS)
  const extra = 3 * (INTRO_GAP - MIN_GAP) * n * (1 - (n - 1) / (2 * BUILDUP_BLOCKS))
  return FIRST_ROW - INTRO_GAP + block * BLOCK_LENGTH + extra
}
const fullSpeedStart = blockStart(BUILDUP_BLOCKS)

function blockAt(distance: number) {
  if (distance >= fullSpeedStart) return BUILDUP_BLOCKS + Math.floor((distance - fullSpeedStart) / BLOCK_LENGTH)
  // A bounded search of the initial blocks only, never of previously
  // traversed road. No per-player spawn queue or history is needed.
  let block = 0
  while (blockStart(block + 1) <= distance) block++
  return block
}

// Early traffic rushes past as the driver enters, clear of the merge lane.
const approach = [[38, 2], [67, -6], [105, -2], [133, 2], [184, -6]]

// Hashing a row instead of advancing a random stream means clients can query
// different view distances and still see exactly the same cars at a given time.
function hash(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return (value ^ (value >>> 16)) >>> 0
}

// Each half of the road has an opening in every single or pair. A triple
// leaves a middle lane open, reachable from either edge in two lane changes.
// At 430 km/h with 25 m/s oncoming, after both 6 m staggers and contact
// windows this gives 0.693 / 1.108 s. A full reversal loses at most two
// steering time constants. Even the slowest car needs only 4 or 8 m divided
// by 9.7 m/s plus 2 × (80 / 850) s, i.e. at most 0.601 / 1.013 s.
const pairs = [[0, 2], [0, 3], [1, 2], [1, 3]]
function occupiedLanes(row: number, roll: number, longGap: boolean) {
  if (row === 0) return [3]
  // Spacing reaches its floor first. The share of pairs and triples keeps
  // growing after that, approaching its limit without closing the route.
  const progress = row / (4 * BUILDUP_BLOCKS)
  const difficulty = progress <= 1 ? 0.8 * progress : 1 - 0.2 / progress
  const chance = roll / 0x100000000
  if (longGap && row > 8 && chance < 0.95 * difficulty) {
    return roll & 256 ? [0, 2, 3] : [0, 1, 3]
  }
  if (row < 3 || chance < 0.85 * (1 - difficulty)) return [(roll >>> 8) % 4]
  return pairs[(roll >>> 8) % 4]
}

function appendGroup(traffic: Traffic[], row: number, centre: number, from: number, to: number,
  seed: number, longGap: boolean) {
  const roll = hash(seed ^ Math.imul(row + 1, 0x9e3779b9))
  const lanes = occupiedLanes(row, roll, longGap)
  // At the slip road, move each group together and stop the lateral drift.
  // This keeps the right lane clear through the merge even for late starters.
  const shift = 1 - smooth((centre - 220) / 100)
  const driftScale = smooth((centre - 320) / 40)
  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i]
    const details = hash(roll ^ (lane + 1))
    const distance = centre + (details % (20 * STAGGER + 1)) / 10 - STAGGER
    if (distance < from || distance > to) continue
    const exit = Math.min(lane, 3 - lanes.length + i)
    const drift = ((details >>> 10) % 91 - 45) / 100
    const x = LANES[lane] - (lane - exit) * 4 * shift + drift * driftScale
    const model = (details >>> 18) % (CARS.length + 2)
    traffic.push({ id: row * 4 + lane, x, distance, speed: ONCOMING_SPEED, car: Math.min(model, CARS.length) })
  }
}

export function trafficAt(elapsed: number, from: number, to: number, seed: number): Traffic[] {
  const traffic: Traffic[] = []
  if (from <= 184 - elapsed * ONCOMING_SPEED) {
    approach.forEach(([start, x], i) => {
      const distance = start - elapsed * ONCOMING_SPEED
      if (distance >= from && distance <= to) {
        traffic.push({ id: i - approach.length, x, distance, speed: ONCOMING_SPEED, car: hash(seed + i) % 11 })
      }
    })
  }
  const travelled = elapsed * ONCOMING_SPEED
  const start = from + travelled - STAGGER
  const end = to + travelled + STAGGER
  if (end < FIRST_ROW) return traffic
  // A block owns the four arrivals after its start. Include the previous
  // block at exact boundaries, since the last arrival lies on the boundary.
  let first = blockAt(start)
  if (first > 0 && blockStart(first) === start) first--
  for (let block = first; blockStart(block) < end; block++) {
    const base = blockStart(block)
    const gap = (blockStart(block + 1) - base - INTRO_GAP) / 3
    const longSlot = hash(seed ^ block) % 4
    for (let slot = 0; slot < 4; slot++) {
      const row = block * 4 + slot
      const centre = base + (slot + 1) * gap + (slot >= longSlot ? INTRO_GAP - gap : 0)
      if (centre < start || centre > end) continue
      appendGroup(traffic, row, centre - travelled, from, to, seed, slot === longSlot)
    }
  }
  return traffic
}

function laneSteer(driver: Driver, traffic: Traffic[]) {
  let nearest = Infinity
  let target = driver.x
  const firstRow = traffic.length ? Math.floor(traffic[0].id / 4) : -1
  for (const lane of LANES) {
    const delta = Math.abs(lane - driver.x)
    if (delta >= nearest) continue
    if (traffic.some(car => Math.floor(car.id / 4) === firstRow && Math.abs(car.x - lane) < 2)) continue
    nearest = delta
    target = lane
  }
  return clamp((target - driver.x) * 0.9, -1, 1)
}

function advanceSpeed(driver: Driver, car: Car, input: Input, effect: Car['ability'] | null, dt: number) {
  let limit = car.topSpeed / 3.6
  if (effect === 'Nitro') limit += 60 / 3.6
  if (effect === 'Power shift') limit += 30 / 3.6
  if (effect === 'Warp') limit = 430 / 3.6
  if (effect === 'Slingshot') limit = Math.max(driver.speed, limit)

  if (input.brake) {
    driver.speed = Math.max(0, driver.speed - (effect === 'Rally grip' ? 48 : 28) * dt)
  } else if (effect === 'Air brake' && driver.savedSpeed) {
    const target = driver.active > 0.65 ? driver.savedSpeed / 2 : driver.savedSpeed
    driver.speed += clamp(target - driver.speed, -130 * dt, 95 * dt)
  } else if (driver.speed > limit) {
    driver.speed = Math.max(limit, driver.speed - 13 * dt)
  } else if (input.throttle) {
    const drag = 0.55 * (driver.speed / limit) ** 2
    const thrust = car.acceleration * (effect === 'Nitro' ? 2 : 1)
    driver.speed = Math.min(limit, driver.speed + thrust * (1 - drag) * dt)
  } else {
    driver.speed = Math.max(0, driver.speed - (1.5 + driver.speed * 0.04) * dt)
  }
}

// Discard floating-point residue so a cooldown never takes an extra tick.
function countdown(remaining: number, dt: number) {
  return remaining - dt < 1e-9 ? 0 : remaining - dt
}

export function stepDriver(driver: Driver, input: Input, seed: number, dt = DT) {
  if (driver.status !== 'racing') return
  const car = CARS[driver.car]
  const oldDistance = driver.distance
  const oldSpeed = driver.speed
  driver.elapsed += dt
  if (input.ability && driver.cooldown <= 0) {
    driver.active = car.duration
    driver.cooldown = car.cooldown
    if (car.ability === 'Power shift') driver.speed = Math.min(driver.speed + 100 / 3.6, (car.topSpeed + 30) / 3.6)
    if (car.ability === 'Warp') driver.speed = 430 / 3.6
    if (car.ability === 'Air brake') driver.savedSpeed = driver.speed
  }
  const effect = driver.active > 0 ? car.ability : null
  advanceSpeed(driver, car, input, effect, dt)
  driver.distance = oldDistance + (oldSpeed + driver.speed) * dt / 2
  let steer = clamp(input.steer, -1, 1)
  if (effect === 'Autopilot' && driver.distance >= MERGE_END) {
    steer = laneSteer(driver, trafficAt(driver.elapsed, driver.distance - 4, driver.distance + 200, seed))
  } else if (effect === 'Lane lock' && Math.abs(steer) < 0.08 && driver.distance >= MERGE_END) {
    steer = laneSteer(driver, [])
  }
  const response = effect === 'Rally grip' ? 0.032 : (140 - car.handling) / 850
  driver.steer += (steer - driver.steer) * (1 - Math.exp(-dt / response))
  const agility = (5.5 + car.handling * 0.07) * (effect === 'Rally grip' ? 1.35 : 1)
  const lateral = driver.steer * agility * Math.min(1, driver.speed / 19)
  const edges = roadEdges(driver.distance)
  const offset = rampX(driver.distance) - rampX(oldDistance)
  driver.x = clamp(driver.x + offset + lateral * dt, edges.left + 0.93, edges.right - 0.93)

  const traffic = trafficAt(driver.elapsed, oldDistance - CLEARANCE - ONCOMING_SPEED * dt, driver.distance + CLEARANCE, seed)
  for (const other of traffic) {
    if (effect === 'Phase' || driver.shieldedId === other.id) continue
    const gap = Math.abs(driver.x - other.x)
    const passed = driver.distance - other.distance > CLEARANCE
    if (!passed && gap < COLLISION_WIDTH) {
      if (effect === 'Shield' && driver.active > 0) {
        driver.active = 0
        driver.shieldedId = other.id
        driver.speed *= 0.8
      } else {
        driver.status = 'crashed'
        break
      }
    }
    if (passed && gap >= COLLISION_WIDTH && gap < 2.8) {
      driver.nearMisses++
      if (effect === 'Slingshot') driver.speed = Math.min(driver.speed + 65 / 3.6, (car.topSpeed + 100) / 3.6)
    }
  }
  driver.peak = Math.max(driver.peak, driver.speed)
  driver.active = countdown(driver.active, dt)
  driver.cooldown = countdown(driver.cooldown, dt)
}
