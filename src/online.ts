import { DT, createDriver, stepDriver, type Driver, type Input } from './game.ts'
import { isDriving, type ClientMessage, type RoomSnapshot, type ServerMessage } from './protocol.ts'

type RoomListener = (room: RoomSnapshot, previous?: RoomSnapshot) => void
type ErrorListener = (message: string, disconnected: boolean) => void

export class Online {
  id = ''
  room?: RoomSnapshot
  private socket?: WebSocket
  private timer?: ReturnType<typeof setTimeout>
  private input?: Input
  private seq = 0
  private receivedAt = 0
  private anchors = new Map<string, Driver>()
  private onRoom: RoomListener
  private onError: ErrorListener

  constructor(onRoom: RoomListener, onError: ErrorListener) {
    this.onRoom = onRoom
    this.onError = onError
  }

  connect(message: Extract<ClientMessage, { type: 'join' | 'create' }>) {
    this.leave()
    const scheme = location.protocol === 'https:' ? 'wss://' : 'ws://'
    let socket: WebSocket
    try {
      socket = new WebSocket(scheme + location.host + '/ws')
    } catch {
      return this.disconnect('Could not open a multiplayer connection.')
    }
    this.socket = socket
    this.expectReply()
    socket.onerror = socket.onclose = () => {
      if (socket === this.socket) this.disconnect(this.room ? 'Connection lost.' : 'Multiplayer server unavailable.')
    }
    socket.onmessage = event => {
      if (socket !== this.socket) return
      let data: ServerMessage
      try {
        data = JSON.parse(event.data)
      } catch {
        return this.disconnect('Invalid multiplayer response.')
      }
      clearTimeout(this.timer)
      if (data?.type === 'welcome') {
        this.id = data.id
        this.send(message)
      } else if (data?.type === 'room') {
        this.update(data)
      } else if (data?.type === 'error') {
        if (!this.room) return this.disconnect(data.message)
        if (this.room.phase === 'countdown' || this.room.phase === 'racing') this.expectReply()
        this.onError(data.message, false)
      } else this.disconnect('Invalid multiplayer response.')
    }
  }

  private expectReply() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.disconnect('Multiplayer connection timed out.'), 8000)
  }

  private disconnect(message: string) {
    this.leave()
    this.onError(message, true)
  }

  leave() {
    clearTimeout(this.timer)
    const socket = this.socket
    this.socket = undefined
    this.id = ''
    this.room = undefined
    this.input = undefined
    this.anchors.clear()
    socket?.close()
  }

  send(message: ClientMessage) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return
    if (message.type === 'leave') return this.leave()
    if (message.type !== 'input') this.expectReply()
    this.socket.send(JSON.stringify(message))
  }

  controls(input: Input) {
    if (this.room?.phase !== 'countdown' && this.room?.phase !== 'racing') return
    const last = this.input
    if (last && last.steer === input.steer && last.throttle === input.throttle
      && last.brake === input.brake && last.ability === input.ability) return
    this.input = { ...input }
    this.send({ type: 'input', seq: this.seq++, input })
  }

  private update(room: RoomSnapshot) {
    const previous = this.room
    const anchors = new Map<string, Driver>()
    if (room.phase === 'racing' && previous?.phase === 'racing' && room.elapsed - previous.elapsed < 0.15) {
      for (const player of room.players) anchors.set(player.id, this.predict(player.id))
    }
    if (room.phase === 'countdown' && previous?.phase !== 'countdown') {
      this.input = undefined
      this.seq = 0
    }
    if (room.phase === 'countdown' || room.phase === 'racing') this.expectReply()
    this.anchors = anchors
    this.receivedAt = performance.now()
    this.room = room
    this.onRoom(room, previous)
  }

  predict(id: string): Driver {
    const room = this.room
    const player = room?.players.find(player => player.id === id)
    if (!player) return createDriver(0)
    const state = player.state
    const pose = { ...state }
    if (room?.phase !== 'racing' || !isDriving(player)) return pose

    const age = Math.min(0.12, (performance.now() - this.receivedAt) / 1000)
    const input = id === this.id && this.input ? this.input
      : { throttle: false, brake: false, steer: state.steer, ability: false }
    for (let t = 0; t < age; t += DT) stepDriver(pose, input, room.seed, Math.min(DT, age - t))
    pose.status = state.status // Only a confirmed collision ends a run.

    // Ease out the difference between the last rendered position and this packet.
    const anchor = this.anchors.get(id)
    if (anchor && Math.abs(anchor.distance - state.distance) < 6 && Math.abs(anchor.x - state.x) < 1.5) {
      const weight = Math.max(0, 1 - age / 0.05)
      pose.x += (anchor.x - state.x) * weight
      pose.distance += (anchor.distance - state.distance) * weight
    }
    return pose
  }
}
