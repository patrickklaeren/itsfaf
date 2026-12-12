import assert from 'node:assert/strict'
import test from 'node:test'
import { engineReading, engines } from '../src/engine.ts'
import { CARS, createDriver } from '../src/game.ts'
import { renderImpact } from '../src/impact-audio.ts'

test('the tachometer and engine traverse six gears, from idle to redline, for every car', () => {
  for (const [index, car] of CARS.entries()) {
    const driver = createDriver(index)
    const spec = engines[car.body]
    let last = engineReading(driver)
    assert.equal(last.rpm, spec.idle)
    assert.equal(last.gear, 1)
    for (let kmh = 1; kmh <= car.topSpeed; kmh++) {
      driver.speed = kmh / 3.6
      const reading = engineReading(driver)
      if (reading.gear > last.gear) {
        assert.equal(reading.gear, last.gear + 1)
        assert.ok(reading.rpm < last.rpm)
      } else {
        assert.ok(reading.rpm >= last.rpm)
      }
      last = reading
    }
    assert.equal(last.gear, 6)
    assert.equal(last.rpm, spec.redline)
  }
})

test('the stereo crash has headroom, separate impact, ignition and landing peaks, and a fading tail', () => {
  const { rate, left, right } = renderImpact()
  assert.equal(left.length, right.length)
  assert.ok(left.every(n => Math.abs(n) < 1))
  assert.ok(right.every(n => Math.abs(n) < 1))
  assert.ok(left.some((n, i) => Math.abs(n - right[i]) > .1))
  const level = (offset: number) => {
    const from = Math.round(rate * offset)
    const count = Math.round(rate * .1)
    let energy = 0
    for (let i = from; i < from + count; i++) energy += left[i] ** 2 + right[i] ** 2
    return Math.sqrt(energy / (2 * count))
  }
  assert.ok(level(0) > level(.4) * 2)
  assert.ok(level(.55) > level(.4) * 2)
  assert.ok(level(1.6) > level(1.34) * 1.5)
  assert.ok(level(3.05) < .02)
})
