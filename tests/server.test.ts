import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import test, { type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import { createGameServer } from '../server.ts'
import { CARS, DT, createDriver, stepDriver } from '../src/game.ts'
import {
  COUNTDOWN, IDLE_LIMIT, MAX_PLAYERS, isDriving, type ClientMessage, type ServerMessage,
} from '../src/protocol.ts'

// Use real sockets and advance only the race clock.
async function setup(t: TestContext) {
  let time = 0
  const server = createGameServer(() => time)
  const connections: WebSocket[] = []
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const host = '127.0.0.1:' + address.port
  t.after(() => {
    for (const socket of connections) socket.terminate()
    server.close()
  })
  async function connect() {
    const socket = new WebSocket('ws://' + host + '/ws')
    connections.push(socket)
    const events = on(socket, 'message', { signal: AbortSignal.timeout(5000) })
    async function read<T extends ServerMessage['type']>(type: T) {
      const event = await events.next()
      assert.ok(!event.done)
      const message: ServerMessage = JSON.parse(event.value[0].toString())
      assert.equal(message.type, type, JSON.stringify(message))
      return message as Extract<ServerMessage, { type: T }>
    }
    const { id } = await read('welcome')
    return {
      id, socket, read,
      send(message: ClientMessage) { socket.send(JSON.stringify(message)) },
      async flush() {
        socket.ping()
        await once(socket, 'pong')
      },
    }
  }
  return { connect, base: 'http://' + host, advance(seconds: number) { time += seconds * 1000 } }
}

test('static server rejects paths outside the build directory', async t => {
  const { base } = await setup(t)
  for (const path of ['/..%2Fserver.ts', '/..%5Cserver.ts', '/%00']) {
    const response = await fetch(base + path)
    assert.equal(response.status, 404)
    await response.text()
  }
})

test('room access, car selection, capacity, host transfer and last-player cleanup', async t => {
  const { connect } = await setup(t)
  const host = await connect()
  host.send({ type: 'create', name: '  Mo  ', car: 0 })
  const lobby = await host.read('room')
  assert.equal(lobby.phase, 'lobby')
  assert.equal(lobby.players[0].name, 'Mo')
  assert.equal(lobby.host, host.id)
  const join = { type: 'join', name: 'Sam', code: lobby.code.toLowerCase(), car: 1 } as const
  host.send({ type: 'start' })
  assert.match((await host.read('error')).message, /another driver/)
  host.send({ type: 'car', car: CARS.length })
  assert.match((await host.read('error')).message, /car/)
  host.send({ type: 'car', car: 4 })
  assert.equal((await host.read('room')).players[0].state.car, 4)

  const guests = []
  for (let i = 1; i < MAX_PLAYERS; i++) {
    const guest = await connect()
    guest.send(join)
    assert.equal((await guest.read('room')).players.length, i + 1)
    guests.push(guest)
  }
  const extra = await connect()
  extra.send(join)
  assert.match((await extra.read('error')).message, /full/)
  host.socket.close()
  assert.equal((await guests.at(-1)!.read('room')).host, guests[0].id)
  for (const guest of guests) {
    guest.send({ type: 'leave' })
    await guest.flush()
  }
  extra.send(join)
  assert.match((await extra.read('error')).message, /not found/)
})

test('synchronised start, authoritative collision, parked driver retirement and fresh rematch', async t => {
  const { connect, advance } = await setup(t)
  const [host, guest, third] = await Promise.all([connect(), connect(), connect()])
  host.send({ type: 'create', name: 'A', car: 1 })
  const { code } = await host.read('room')
  guest.send({ type: 'join', code, name: 'B', car: 0 })
  assert.deepEqual(await guest.read('room'), await host.read('room'))
  guest.send({ type: 'start' })
  assert.match((await guest.read('error')).message, /host/)
  host.send({ type: 'start' })
  const start = await host.read('room')
  assert.deepEqual(await guest.read('room'), start)
  assert.equal(start.elapsed, -COUNTDOWN)
  assert.equal(start.phase, 'countdown')
  third.send({ type: 'join', code, name: 'C', car: 0 })
  assert.match((await third.read('error')).message, /in progress/)

  const input = { throttle: true, brake: false, steer: 0, ability: false }
  guest.send({ type: 'input', seq: 1, input: { ...input, steer: 2 } })
  assert.match((await guest.read('error')).message, /controls/)
  guest.send({ type: 'input', seq: 2, input })
  guest.send({ type: 'input', seq: 1, input: { ...input, throttle: false } })
  await guest.flush()
  advance(COUNTDOWN + 1)
  const race = await guest.read('room')
  assert.deepEqual(await host.read('room'), race)
  assert.equal(race.phase, 'racing')
  assert.equal(race.elapsed, 1)
  assert.equal(race.players[0].id, guest.id)
  assert.equal(race.players[0].ack, 2)
  const expected = createDriver(0)
  for (let i = 0; i < Math.round(1 / DT); i++) stepDriver(expected, input, race.seed)
  assert.deepEqual(race.players[0].state, expected)

  advance(IDLE_LIMIT - 2)
  const warning = await guest.read('room')
  assert.deepEqual(await host.read('room'), warning)
  assert.equal(warning.phase, 'racing')
  assert.equal(warning.players[0].state.status, 'crashed')
  assert.equal(warning.players[1].idle, IDLE_LIMIT - 1)
  assert.ok(isDriving(warning.players[1]))
  host.send({ type: 'input', seq: 0, input: { throttle: false, brake: true, steer: 1, ability: false } })
  await host.flush()
  advance(1)
  const results = await guest.read('room')
  assert.deepEqual(await host.read('room'), results)
  assert.equal(results.phase, 'results')
  assert.equal(results.elapsed, IDLE_LIMIT)
  assert.equal(results.players[0].id, guest.id)
  assert.equal(results.players[0].retired, false)
  assert.equal(results.players[1].retired, true)
  assert.equal(results.players[1].state.status, 'racing')
  assert.ok(!results.players.some(isDriving))
  host.send({ type: 'start' })
  const rematch = await guest.read('room')
  assert.equal(rematch.phase, 'countdown')
  assert.ok(rematch.players.every(p => isDriving(p) && !p.state.distance && !p.idle && p.ack === -1))
})

test('forward progress keeps a round alive past three minutes and retired drivers stay frozen', async t => {
  const { connect, advance } = await setup(t)
  const [host, guest] = await Promise.all([connect(), connect()])
  host.send({ type: 'create', name: 'Parked', car: 1 })
  const { code } = await host.read('room')
  guest.send({ type: 'join', code, name: 'Moving', car: 0 })
  await host.read('room')
  host.send({ type: 'start' })
  const { seed } = await host.read('room')
  advance(COUNTDOWN)
  await host.read('room')
  const expected = createDriver(0)
  const gas = { throttle: true, brake: false, steer: 0, ability: false }
  const brake = { ...gas, throttle: false, brake: true }
  let seq = 0
  async function drive(input: typeof gas, seconds: number) {
    guest.send({ type: 'input', seq: seq++, input })
    await guest.flush()
    advance(seconds)
    const room = await host.read('room')
    for (let i = 0; i < Math.round(seconds / DT); i++) stepDriver(expected, input, seed)
    assert.equal(room.phase, 'racing')
    assert.equal(room.players[0].id, guest.id)
    assert.ok(isDriving(room.players[0]))
    assert.deepEqual(room.players[0].state, expected)
    return room
  }

  // Short bursts on the entrance ramp avoid any dependence on the traffic seed.
  for (let i = 0; i < 8; i++) {
    await drive(gas, .5)
    const room = await drive(brake, 24.5)
    assert.equal(room.elapsed, (i + 1) * 25)
    if (room.elapsed < IDLE_LIMIT) continue
    const parked = room.players[1]
    assert.equal(parked.retired, true)
    assert.equal(parked.idle, IDLE_LIMIT)
    assert.equal(parked.state.distance, 0)
    assert.ok(Math.abs(parked.state.elapsed - IDLE_LIMIT) < DT)
    host.send({ type: 'input', seq: i, input: gas })
    await host.flush()
  }
  advance(IDLE_LIMIT)
  const results = await host.read('room')
  assert.equal(results.phase, 'results')
  assert.ok(results.elapsed > 200)
  assert.ok(results.players.every(p => p.retired && p.state.status === 'racing'))
  assert.equal(results.players[0].id, guest.id)
  assert.equal(results.players[0].state.distance, expected.distance)
})

test('a short boost tap counts and the last collision ends the round immediately', async t => {
  const { connect, advance } = await setup(t)
  const [host, guest] = await Promise.all([connect(), connect()])
  host.send({ type: 'create', name: 'A', car: 0 })
  const { code } = await host.read('room')
  guest.send({ type: 'join', code, name: 'B', car: 0 })
  await host.read('room')
  host.send({ type: 'start' })
  await host.read('room')
  const input = { throttle: true, brake: false, steer: 0, ability: false }
  host.send({ type: 'input', seq: 0, input: { ...input, ability: true } })
  host.send({ type: 'input', seq: 1, input })
  guest.send({ type: 'input', seq: 0, input })
  await Promise.all([host.flush(), guest.flush()])
  advance(COUNTDOWN + 1)
  const race = await host.read('room')
  assert.ok(race.players[0].state.active > 0)
  assert.ok(race.players[0].state.speed > race.players[1].state.speed)
  advance(19)
  const results = await host.read('room')
  assert.equal(results.phase, 'results')
  assert.ok(results.elapsed < 20)
  assert.ok(results.players.every(p => p.state.status === 'crashed'))
  assert.ok(results.players[0].state.distance > results.players[1].state.distance)
})

test('the last active driver leaving ends the round and transfers hosting to a retired driver', async t => {
  const { connect, advance } = await setup(t)
  const [host, guest] = await Promise.all([connect(), connect()])
  host.send({ type: 'create', name: 'A', car: 0 })
  const { code } = await host.read('room')
  guest.send({ type: 'join', code, name: 'B', car: 1 })
  await guest.read('room')
  host.send({ type: 'start' })
  await guest.read('room')
  advance(COUNTDOWN + IDLE_LIMIT - 1)
  const waiting = await guest.read('room')
  assert.ok(waiting.players.every(isDriving))
  host.send({ type: 'input', seq: 0, input: { throttle: true, brake: false, steer: 0, ability: false } })
  await host.flush()
  advance(1)
  const race = await guest.read('room')
  assert.equal(race.phase, 'racing')
  assert.ok(isDriving(race.players[0]))
  assert.equal(race.players[1].retired, true)
  host.socket.close()
  const results = await guest.read('room')
  assert.equal(results.phase, 'results')
  assert.equal(results.host, guest.id)
  assert.deepEqual(results.players, [race.players[1]])
})
