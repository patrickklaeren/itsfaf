import type { Driver, Input } from './game.ts'

export const MAX_PLAYERS = 6
export const MAX_NAME = 16
export const CODE_LENGTH = 4
export const COUNTDOWN = 3
export const IDLE_LIMIT = 30

export type ClientMessage =
  | { type: 'create'; name: string; car: number }
  | { type: 'join'; code: string; name: string; car: number }
  | { type: 'car'; car: number }
  | { type: 'start' }
  | { type: 'input'; seq: number; input: Input }
  | { type: 'leave' }

export interface PlayerSnapshot {
  id: string
  name: string
  car: number
  state: Driver
  /** Seconds since the driver last advanced one metre. */
  idle: number
  /** Time spent parked ends a run without faking a collision. */
  retired: boolean
  /** Latest input sequence applied in this round, or -1 before the first input. */
  ack: number
}

export function isDriving(player: PlayerSnapshot) {
  return !player.retired && player.state.status === 'racing'
}

export interface RoomSnapshot {
  type: 'room'
  code: string
  host: string
  phase: 'lobby' | 'countdown' | 'racing' | 'results'
  seed: number
  /** Race clock in seconds, negative during the countdown. */
  elapsed: number
  /** Furthest first, including stopped drivers at their last recorded distance. */
  players: PlayerSnapshot[]
}

export type ServerMessage =
  | { type: 'welcome'; id: string }
  | { type: 'error'; message: string }
  | RoomSnapshot
