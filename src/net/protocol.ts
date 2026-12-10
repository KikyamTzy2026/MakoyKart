/** Wire protocol for MakoyX Kart online rooms (host-authoritative). */

export const NET_VERSION = 1;
export const MAX_PLAYERS = 10;
export const STATE_HZ = 20;
export const INPUT_HZ = 30;

export type NetRole = 'offline' | 'host' | 'client';

export interface NetPlayerInfo {
  peerId: string;
  name: string;
  /** Roster / grid seat 0..9 */
  seat: number;
  ready: boolean;
}

/** Compact kart snapshot — host → clients @ STATE_HZ */
export interface KartSnap {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  spd: number;
  lap: number;
  place: number;
  finished: number; // 0/1
  steer: number;
  drift: number; // -1,0,1
}

export interface InputSnap {
  seat: number;
  steer: number;
  accel: number;
  brake: number;
  drift: number; // 0/1
  item: number; // 0/1 pressed
  look: number; // 0/1
}

export type NetMsg =
  | { t: 'join'; v: number; name: string }
  | { t: 'welcome'; v: number; you: string; host: string; room: string; players: NetPlayerInfo[] }
  | { t: 'roster'; players: NetPlayerInfo[] }
  | { t: 'chat'; name: string; text: string }
  | { t: 'start'; seats: number[]; names: string[] }
  | { t: 'input'; seq: number; input: InputSnap }
  | { t: 'state'; seq: number; time: number; phase: number; karts: KartSnap[] }
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  | { t: 'leave'; peerId: string }
  | { t: 'error'; reason: string };

export function roomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += alphabet[(Math.random() * alphabet.length) | 0];
  return s;
}

export function peerIdForRoom(code: string): string {
  return `makoyx-${code.toUpperCase()}`;
}
