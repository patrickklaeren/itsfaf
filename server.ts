import { randomInt, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { CARS, DT, createDriver, stepDriver, type Input } from './src/game.ts'
import {
  CODE_LENGTH, COUNTDOWN, IDLE_LIMIT, MAX_NAME, MAX_PLAYERS, isDriving,
  type ClientMessage, type PlayerSnapshot, type RoomSnapshot, type ServerMessage,
} from './src/protocol.ts'

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
}

// Link preview crawlers read the HTML before the game runs. Give them
// absolute URLs, even when TLS terminates at a reverse proxy.
function socialTags(html: string, req: IncomingMessage) {
  const https = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https'
  const host = req.headers.host ?? 'localhost'
  const origin = new URL(process.env.PUBLIC_ORIGIN || `${https ? 'https' : 'http'}://${host}`).origin
  if (!/^https?:\/\/[a-z0-9.\-:\[\]]+$/i.test(origin)) throw new Error('Invalid public origin')
  return html.replaceAll('content="/', `content="${origin}/`)
}

// A browser can request just the first few bytes to probe an MP3, then
// resume elsewhere in the track. Stream only the requested section.
async function serveMusic(req: IncomingMessage, res: ServerResponse, file: string) {
  const { size } = await stat(file)
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  let start = 0, end = size - 1
  res.setHeader('Accept-Ranges', 'bytes')
  if (range) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]))
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
      return
    }
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'audio/mpeg', 'Content-Length': end - start + 1, 'Cache-Control': 'public, max-age=3600',
  })
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(file, { start, end })
  res.on('close', () => stream.destroy())
  stream.on('error', () => res.destroy()).pipe(res)
}

const serve: RequestListener = async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
    const filename = path === '/' ? 'index.html' : path.slice(1)
    // Only serve ordinary asset paths from the Vite output directory.
    if (filename.split('/').every(part => /^[\w-][\w. -]*$/.test(part) && !part.endsWith('.'))) {
      const file = join(import.meta.dirname, 'dist', filename)
      if (filename === 'music.mp3') {
        await serveMusic(req, res, file)
        return
      }
      const data = filename === 'index.html' ? socialTags(await readFile(file, 'utf8'), req) : await readFile(file)
      res.writeHead(200, { 'Content-Type': mimeTypes[extname(filename)] ?? 'application/octet-stream' })
      res.end(data)
      return
    }
  } catch {
    // Missing assets and malformed paths get the same response.
  }
  res.writeHead(404).end('Not found')
}

interface Client {
  socket: WebSocket
  room?: Room
  player: PlayerSnapshot
  input: Input
  seq: number
  abilityPressed: boolean
  progressTick: number
  progressDistance: number
}

interface Room {
  code: string
  members: Client[] // Join order. The oldest connected driver is the host.
  phase: RoomSnapshot['phase']
  seed: number
  startAt: number
  tick: number
}

const neutral: Input = { throttle: false, brake: false, steer: 0, ability: false }
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const framesPerSnapshot = Math.round(1 / (20 * DT))

function reset(client: Client, car: number) {
  client.player.car = car
  client.player.state = createDriver(car)
  client.player.ack = -1
  client.player.idle = 0
  client.player.retired = false
  client.progressTick = 0
  client.progressDistance = 0
  client.seq = -1
  client.input = neutral
  client.abilityPressed = false
}

function send(socket: WebSocket, data: string) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 1024 * 1024) socket.terminate()
  else socket.send(data)
}

function broadcast(room: Room) {
  const players = room.members.map(member => member.player)
  players.sort((a, b) => b.state.distance - a.state.distance)
  const snapshot: RoomSnapshot = {
    type: 'room', code: room.code, host: room.members[0].player.id, phase: room.phase,
    seed: room.seed, elapsed: room.tick * DT, players,
  }
  const data = JSON.stringify(snapshot)
  for (const member of room.members) send(member.socket, data)
}

function active(room: Room) {
  return room.phase === 'countdown' || room.phase === 'racing'
}

function allOut(room: Room) {
  return room.members.every(member => !isDriving(member.player))
}

function advance(room: Room, now: number) {
  if (!active(room)) return
  const previous = room.tick
  const target = Math.floor((now - room.startAt) / 1000 / DT)
  if (target <= previous) return
  if (room.phase === 'countdown') {
    room.tick = Math.min(0, target)
    if (room.tick === 0) room.phase = 'racing'
  }
  // Use the same fixed step as solo play, even when a timer fires late.
  while (room.tick < target) {
    room.tick++
    for (const member of room.members) {
      const { player, input } = member
      if (!isDriving(player)) continue
      const controls = member.abilityPressed ? { ...input, ability: true } : input
      stepDriver(player.state, controls, room.seed)
      member.abilityPressed = false
      player.ack = member.seq
      // Only forward progress resets the timer. Braking, steering or sending
      // more packets while parked cannot keep everybody else waiting.
      if (player.state.distance - member.progressDistance >= 1) {
        member.progressDistance = player.state.distance
        member.progressTick = room.tick
      }
      player.idle = (room.tick - member.progressTick) * DT
      player.retired = player.state.status === 'racing' && player.idle >= IDLE_LIMIT
    }
    if (allOut(room)) {
      room.phase = 'results'
      broadcast(room)
      return
    }
  }
  if (Math.floor(previous / framesPerSnapshot) !== Math.floor(room.tick / framesPerSnapshot)) {
    broadcast(room)
  }
}

function validCar(car: number) {
  return Number.isInteger(car) && car >= 0 && car < CARS.length
}

function validInput(input: Input) {
  return input && typeof input.throttle === 'boolean' && typeof input.brake === 'boolean'
    && typeof input.ability === 'boolean' && Number.isFinite(input.steer) && Math.abs(input.steer) <= 1
}

export function createGameServer(now = () => performance.now()) {
  const server = createServer(serve)
  const sockets = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 })
  const rooms = new Map<string, Room>()

  function leave(client: Client) {
    const room = client.room
    if (!room) return
    delete client.room
    room.members.splice(room.members.indexOf(client), 1)
    if (!room.members.length) {
      rooms.delete(room.code)
      return
    }
    if (active(room) && allOut(room)) room.phase = 'results'
    broadcast(room)
  }

  function handle(client: Client, message: ClientMessage) {
    const error = (text: string) => send(client.socket, JSON.stringify({
      type: 'error', message: text,
    } satisfies ServerMessage))
    const room = client.room
    if (message?.type === 'leave') return leave(client)
    if (message?.type === 'create' || message?.type === 'join') {
      if (room) return error('Leave your current room first.')
      if (typeof message.name !== 'string' || !validCar(message.car)) return error('Invalid driver or car.')
      let destination: Room | undefined
      if (message.type === 'create') {
        let code: string
        do {
          code = Array.from({ length: CODE_LENGTH }, () => alphabet[randomInt(alphabet.length)]).join('')
        } while (rooms.has(code))
        destination = { code, members: [], phase: 'lobby', seed: 0, startAt: 0, tick: 0 }
        rooms.set(code, destination)
      } else {
        if (typeof message.code === 'string') destination = rooms.get(message.code.trim().toUpperCase())
        if (!destination) return error('Room not found. Check the code.')
        if (active(destination)) return error('Race in progress. Join after the round.')
        if (destination.members.length >= MAX_PLAYERS) return error('This room is full.')
      }
      client.player.name = message.name.replace(/[\p{C}<>&]/gu, '').trim().slice(0, MAX_NAME) || 'Driver'
      reset(client, message.car)
      client.room = destination
      destination.members.push(client)
      return broadcast(destination)
    }
    if (!room) return error('Create or join a room first.')
    switch (message?.type) {
      case 'car':
        if (active(room)) return error('Wait for the race to end.')
        if (!validCar(message.car)) return error('Invalid car.')
        client.player.car = message.car
        if (room.phase === 'lobby') reset(client, message.car)
        return broadcast(room)
      case 'start':
        if (room.members[0] !== client) return error('Only the host can start the race.')
        if (active(room)) return error('Race already in progress.')
        if (room.members.length < 2) return error('Waiting for another driver.')
        room.phase = 'countdown'
        room.seed = randomInt(1, 0x80000000)
        room.tick = -Math.round(COUNTDOWN / DT)
        room.startAt = now() + COUNTDOWN * 1000
        for (const member of room.members) reset(member, member.player.car)
        return broadcast(room)
      case 'input':
        if (!active(room) || !isDriving(client.player)) return
        if (!Number.isSafeInteger(message.seq) || message.seq <= client.seq) return
        if (!validInput(message.input)) return error('Invalid controls.')
        client.seq = message.seq
        // Keep a tap even if the release arrives in the same simulation tick.
        client.abilityPressed ||= message.input.ability && !client.input.ability
        client.input = message.input
        return
      default:
        return error('Unknown message.')
    }
  }

  // Remove disconnected hosts even if the network vanishes without a close frame.
  const pending = new WeakSet<WebSocket>()
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (pending.has(socket)) socket.terminate()
      else {
        pending.add(socket)
        socket.ping()
      }
    }
  }, 20_000)
  const ticker = setInterval(() => {
    const time = now()
    for (const room of rooms.values()) advance(room, time)
  }, 1000 * DT)
  server.on('close', () => {
    clearInterval(ticker)
    clearInterval(heartbeat)
    sockets.close()
  })
  sockets.on('connection', socket => {
    const id = randomUUID()
    const client: Client = {
      socket, player: { id, name: '', car: 0, state: createDriver(0), ack: -1, idle: 0, retired: false },
      input: neutral, seq: -1, abilityPressed: false, progressTick: 0, progressDistance: 0,
    }
    send(socket, JSON.stringify({ type: 'welcome', id } satisfies ServerMessage))
    socket.on('pong', () => pending.delete(socket))
    socket.on('close', () => leave(client))
    socket.on('error', () => socket.terminate())
    socket.on('message', (data, binary) => {
      if (binary) return socket.close(1003, 'Text messages only')
      let message: ClientMessage
      try {
        message = JSON.parse(data.toString())
      } catch {
        return socket.close(1007, 'Invalid JSON')
      }
      handle(client, message)
    })
  })
  return server
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8787)
  createGameServer().listen(port, () => console.log('ITSFAF running on http://localhost:' + port))
}
