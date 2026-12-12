import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CARS, DT, createDriver, rampX, roadEdges, stepDriver, trafficAt,
  type Driver, type Input, type Traffic,
} from '../src/game.ts'

const seed = 42
const gas: Input = { throttle: true, brake: false, steer: 0, ability: false }
const power = { ...gas, ability: true }

function drive(driver: Driver, seconds: number, input = gas) {
  for (let tick = 0; tick < Math.round(seconds / DT); tick++) stepDriver(driver, input, seed)
}

test('every car follows the entrance ramp to the outside lane and can brake to a stop', () => {
  assert.equal(CARS.length, 10)
  assert.equal(new Set(CARS.map(car => car.ability)).size, CARS.length)
  assert.equal(new Set(CARS.map(car => car.handling)).size, CARS.length)
  assert.deepEqual(roadEdges(0), { left: 13, right: 17 })
  assert.deepEqual(roadEdges(180), { left: -8, right: 8 })
  for (const index of CARS.keys()) {
    const d = createDriver(index)
    while (d.distance < 180) {
      stepDriver(d, gas, seed)
      assert.ok(d.elapsed < 8)
      assert.ok(Math.abs(d.x - rampX(d.distance)) < 0.001)
    }
    assert.equal(d.x, 6)
    drive(d, 3, { ...gas, brake: true })
    assert.equal(d.speed, 0)
    assert.equal(d.status, 'racing')
  }
})

test('traffic depends only on time and seed, moves towards the driver and leaves room to merge', () => {
  const all = trafficAt(0, 0, 5000, seed)
  assert.deepEqual(trafficAt(0, 1080, 2640, seed), all.filter(c => c.distance >= 1080 && c.distance <= 2640))
  assert.notDeepEqual(all, trafficAt(0, 0, 5000, seed + 1))
  const next = trafficAt(1, 0, 5000, seed)
  for (const vehicle of all) {
    const later = next.find(car => car.id === vehicle.id)!
    assert.ok(Math.abs(vehicle.distance - later.distance - vehicle.speed) < 1e-8)
    assert.equal(later.car, vehicle.car)
  }
  const merge = trafficAt(90, 0, 220, seed)
  assert.ok(merge.length > 0 && merge.every(car => car.x < 3))
})

test('a straight run crashes after the ramp and stays frozen until restarted', () => {
  const d = createDriver(0)
  drive(d, 10)
  assert.equal(d.status, 'crashed')
  assert.ok(d.distance > 350 && d.distance < 410)
  const result = { ...d }
  drive(d, 1, power)
  assert.deepEqual(d, result)
})

const lanes = [-6, -2, 2, 6]
const rowOf = (car: Traffic) => Math.floor(car.id / 4)
const clearLanes = (row: Traffic[]) => lanes.filter(x => row.every(c => Math.abs(x - c.x) > 2))

test('each group has a reachable opening, even reversing the slowest steering at maximum boost', () => {
  // Start on the far side of the bot's tolerance band with the wheel fully
  // turned the wrong way. Measure real physics, including the steering lag.
  const slowest = [0, 0, 0]
  for (const span of [1, 2]) {
    for (const car of CARS.keys()) {
      const d = { ...highway(car), steer: -1, x: -2.8 }
      const target = -2 + 4 * span
      while (d.x < target - 0.8) {
        stepDriver(d, { ...gas, steer: 1 }, seed)
        assert.ok(d.elapsed < 1.1)
      }
      slowest[span] = Math.max(slowest[span], d.elapsed)
      drive(d, 0.5)
      assert.ok(Math.abs(target - d.x) < 0.8)
    }
    // Deduct both cars' longitudinal stagger, both contact windows and
    // two ticks of input quantisation from the theoretical minimum gap.
    const spacing = span === 1 ? 120 : 180
    for (const kmh of [Math.max(...CARS.map(c => c.topSpeed)), 430]) {
      const usable = (spacing - 2 * (6 + 3.95)) / (kmh / 3.6 + 25) - 2 * DT
      assert.ok(usable > slowest[span])
    }
  }
  for (let s = 0; s < 24; s++) {
    const groups = new Map<number, Traffic[]>()
    for (const car of trafficAt(0, 300, 60000, s)) {
      const id = rowOf(car)
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)!.push(car)
    }
    let previous = [6]
    let last = 180
    let expected = 0
    for (const [id, row] of groups) {
      assert.equal(id, expected++)
      assert.ok(row.length >= 1 && row.length <= 3)
      const open = clearLanes(row)
      const span = row.length === 3 ? 2 : 1
      const separation = Math.min(...row.map(c => c.distance)) - last
      assert.ok(separation >= (span === 1 ? 120 : 180) - 12 - 1e-6)
      for (const x of previous) assert.ok(open.some(y => Math.abs(y - x) <= span * 4))
      for (const x of open) assert.ok(row.every(c => Math.abs(c.x - x) > 1.76 + 0.8))
      previous = open
      last = Math.max(...row.map(c => c.distance))
    }
  }
})

test('traffic gets denser and remains deterministic at extreme distances and times', () => {
  const density = (start: number) => {
    let vehicles = 0
    for (let s = 0; s < 32; s++) vehicles += trafficAt(0, start, start + 5400, s).length
    return vehicles
  }
  const early = density(600)
  const minimumSpacing = density(11000)
  const longRun = density(300000)
  assert.ok(minimumSpacing > early * 1.5)
  assert.ok(longRun > minimumSpacing * 1.04)
  for (const distance of [10600, 1e9, 1e12]) {
    const elapsed = distance / 100
    const traffic = trafficAt(elapsed, distance, distance + 3000, seed)
    assert.ok(traffic.length > 40 && traffic.length < 70)
    assert.equal(new Set(traffic.map(c => c.id)).size, traffic.length)
    const slice = trafficAt(elapsed, distance + 230, distance + 960, seed)
    assert.deepEqual(slice, traffic.filter(c => c.distance >= distance + 230 && c.distance <= distance + 960))
    assert.deepEqual(trafficAt(elapsed + 1, distance - 25, distance + 2975, seed),
      traffic.map(c => ({ ...c, distance: c.distance - 25 })))
  }
})

test('all cars survive 15 km at full throttle, including mature traffic and boosted runs', () => {
  for (const s of [0, seed, 0xffffffff]) {
    for (const index of CARS.keys()) {
      const d = createDriver(index)
      while (d.status === 'racing' && d.distance < 15000 && d.elapsed < 240) {
        let steer = 0
        if (d.distance >= 180) {
          // Use only the next visible group and digital left/right inputs.
          const traffic = trafficAt(d.elapsed, d.distance - 5, d.distance + 220, s)
          const group = traffic.filter(c => rowOf(c) === rowOf(traffic[0]))
          const available = clearLanes(group)
          const target = available.sort((a, b) => Math.abs(d.x - a) - Math.abs(d.x - b))[0]
          if (Math.abs(target - d.x) > 0.8) steer = Math.sign(target - d.x)
        }
        stepDriver(d, { ...gas, steer, ability: s === seed }, s)
      }
      assert.equal(d.status, 'racing', CARS[index].name + ' at ' + d.distance + ' m, seed ' + s)
      assert.ok(d.distance >= 15000)
      assert.ok(d.peak >= CARS[index].topSpeed / 3.6)
    }
  }
})

function highway(car: number) {
  return { ...createDriver(car), x: 6, distance: 250, speed: 60 }
}

test('Nitro, Power shift and Warp have separate thrust, speed and cooldown effects', () => {
  const normal = createDriver(0)
  const nitro = createDriver(0)
  drive(normal, 1)
  drive(nitro, 1, power)
  assert.ok(nitro.speed > normal.speed * 1.9)
  assert.ok(nitro.cooldown < CARS[0].cooldown && nitro.active < CARS[0].duration)
  drive(nitro, 3, power)
  assert.equal(nitro.active, 0)
  assert.ok(nitro.cooldown > 0)
  const muscle = createDriver(3)
  const hyper = createDriver(8)
  stepDriver(muscle, power, seed)
  stepDriver(hyper, power, seed)
  assert.equal(Math.floor(muscle.speed * 3.6), 100)
  assert.equal(hyper.speed * 3.6, 430)
})

test('Lane lock recentres, Rally grip turns and brakes harder, Air brake restores the saved speed', () => {
  const hatch = highway(1)
  hatch.x = 3.4
  drive(hatch, 1, power)
  assert.ok(Math.abs(hatch.x - 2) < 0.01)
  const rally = highway(5)
  const normal = highway(5)
  drive(rally, 0.25, { ...power, steer: -1, brake: true })
  drive(normal, 0.25, { ...gas, steer: -1, brake: true })
  assert.ok(rally.x < normal.x && rally.speed < normal.speed)
  const classic = highway(9)
  drive(classic, 0.5, power)
  assert.equal(classic.speed, 30)
  drive(classic, 0.8)
  assert.equal(classic.speed, 60)
})

test('holding an ability only reactivates it after its cooldown, on the next tick', () => {
  const d = createDriver(1)
  const idle = { ...power, throttle: false }
  const car = CARS[d.car]
  drive(d, car.duration, idle)
  assert.equal(d.active, 0)
  drive(d, car.cooldown - car.duration, idle)
  assert.equal(d.cooldown, 0)
  stepDriver(d, idle, seed)
  assert.equal(d.active, car.duration - DT)
})

test('Shield is consumed, Phase passes through and Autopilot steers away from danger', () => {
  const firstCar = trafficAt(0, 250, 700, seed)[0]
  for (const index of [0, 2, 4, 7]) {
    const d = highway(index)
    d.distance = firstCar.distance - 85
    drive(d, 1.25, power)
    if (index === 0) {
      assert.equal(d.status, 'crashed')
      continue
    }
    assert.equal(d.status, 'racing')
    if (index === 2) assert.equal(d.active, 0)
    if (index === 4) assert.ok(d.active > 0 && d.x === 6)
    if (index === 7) assert.ok(d.x < 4)
  }
})

test('each near miss counts once and Slingshot rewards it with extra speed', () => {
  const car = trafficAt(0, 250, 700, seed)[0]
  const normal = { ...highway(6), distance: car.distance - 8, x: car.x - 2.1 }
  const boosted = { ...normal }
  drive(normal, 0.5)
  drive(boosted, 0.5, power)
  assert.equal(normal.nearMisses, 1)
  assert.equal(boosted.nearMisses, 1)
  assert.ok(boosted.speed > normal.speed + 15)
})
