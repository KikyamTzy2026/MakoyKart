/**
 * Online room session for MakoyX Kart.
 *
 * Host-authoritative:
 *  - Host runs the full race simulation.
 *  - Clients send keyboard input and receive kart snapshots.
 *  - Signaling via PeerJS public cloud (no extra server to deploy).
 *  - Static frontend still deploys to Vercel.
 *
 * Each player uses their own device + keyboard (or touch). Up to 10 players.
 */

import type { DataConnection, Peer as PeerType } from 'peerjs';
import {
  MAX_PLAYERS,
  NET_VERSION,
  peerIdForRoom,
  roomCode,
  type InputSnap,
  type KartSnap,
  type NetMsg,
  type NetPlayerInfo,
  type NetRole,
} from './protocol';

export type NetEvents = {
  onRoster?: (players: NetPlayerInfo[], role: NetRole, room: string) => void;
  onStart?: (seats: number[], names: string[]) => void;
  onState?: (seq: number, time: number, phase: number, karts: KartSnap[]) => void;
  onError?: (reason: string) => void;
  onStatus?: (text: string) => void;
};

function loadPeer(): Promise<typeof import('peerjs')> {
  // Vite will resolve peerjs from node_modules once installed.
  return import('peerjs');
}

export class NetSession {
  role: NetRole = 'offline';
  room = '';
  localName = 'Racer';
  localPeerId = '';
  localSeat = 0;
  players: NetPlayerInfo[] = [];
  /** Latest input from each remote seat (host only). */
  remoteInputs = new Map<number, InputSnap>();
  /** Last state for clients to render. */
  lastState: { seq: number; time: number; phase: number; karts: KartSnap[] } | null = null;
  events: NetEvents = {};

  private peer: PeerType | null = null;
  private conns = new Map<string, DataConnection>();
  private inputSeq = 0;
  private stateSeq = 0;
  private started = false;

  get isNet() {
    return this.role !== 'offline';
  }
  get isHost() {
    return this.role === 'host';
  }
  get isClient() {
    return this.role === 'client';
  }
  get playerCount() {
    return this.players.length;
  }

  async createRoom(name: string): Promise<string> {
    await this.disconnect();
    this.localName = (name || 'Host').slice(0, 12);
    this.room = roomCode();
    this.role = 'host';
    this.started = false;
    this.events.onStatus?.('Creating room…');

    const { Peer } = await loadPeer();
    const id = peerIdForRoom(this.room);
    this.peer = new Peer(id, { debug: 1 });

    await new Promise<void>((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Room create timeout')), 12000);
      this.peer!.on('open', (pid) => {
        clearTimeout(to);
        this.localPeerId = pid;
        this.players = [{
          peerId: pid,
          name: this.localName,
          seat: 0,
          ready: true,
        }];
        this.localSeat = 0;
        this.events.onStatus?.(`Room ${this.room}`);
        this.events.onRoster?.(this.players, this.role, this.room);
        resolve();
      });
      this.peer!.on('error', (err) => {
        clearTimeout(to);
        reject(err);
      });
    });

    this.peer.on('connection', (conn) => this.onHostConnection(conn));
    return this.room;
  }

  async joinRoom(code: string, name: string): Promise<void> {
    await this.disconnect();
    this.localName = (name || 'Racer').slice(0, 12);
    this.room = code.trim().toUpperCase();
    this.role = 'client';
    this.started = false;
    this.events.onStatus?.(`Joining ${this.room}…`);

    const { Peer } = await loadPeer();
    this.peer = new Peer({ debug: 1 });

    await new Promise<void>((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Peer open timeout')), 12000);
      this.peer!.on('open', (pid) => {
        clearTimeout(to);
        this.localPeerId = pid;
        resolve();
      });
      this.peer!.on('error', (err) => {
        clearTimeout(to);
        reject(err);
      });
    });

    const hostId = peerIdForRoom(this.room);
    const conn = this.peer.connect(hostId, { reliable: true });
    await new Promise<void>((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Could not reach host — check room code')), 12000);
      conn.on('open', () => {
        clearTimeout(to);
        this.conns.set(hostId, conn);
        this.wireConn(conn);
        this.send(conn, { t: 'join', v: NET_VERSION, name: this.localName });
        resolve();
      });
      conn.on('error', (err) => {
        clearTimeout(to);
        reject(err);
      });
    });
  }

  /** Host: begin the race for everyone. */
  startRace() {
    if (!this.isHost || this.started) return;
    this.started = true;
    const seats = this.players.map((p) => p.seat);
    const names = this.players.map((p) => p.name);
    this.broadcast({ t: 'start', seats, names });
    this.events.onStart?.(seats, names);
  }

  /** Client → host: local keyboard state. */
  sendInput(input: InputSnap) {
    if (!this.isClient) return;
    this.inputSeq++;
    const hostId = peerIdForRoom(this.room);
    const conn = this.conns.get(hostId);
    if (!conn) return;
    this.send(conn, { t: 'input', seq: this.inputSeq, input });
  }

  /** Host → all clients: world snapshot. */
  broadcastState(time: number, phase: number, karts: KartSnap[]) {
    if (!this.isHost) return;
    this.stateSeq++;
    this.broadcast({ t: 'state', seq: this.stateSeq, time, phase, karts });
  }

  async disconnect() {
    for (const c of this.conns.values()) {
      try { c.close(); } catch { /* */ }
    }
    this.conns.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* */ }
    }
    this.peer = null;
    this.role = 'offline';
    this.room = '';
    this.players = [];
    this.remoteInputs.clear();
    this.lastState = null;
    this.started = false;
  }

  // ---------------------------------------------------------------------------

  private onHostConnection(conn: DataConnection) {
    conn.on('open', () => {
      if (this.players.length >= MAX_PLAYERS) {
        this.send(conn, { t: 'error', reason: 'Room full (10/10)' });
        conn.close();
        return;
      }
      this.conns.set(conn.peer, conn);
      this.wireConn(conn);
    });
  }

  private wireConn(conn: DataConnection) {
    conn.on('data', (raw) => this.onMsg(conn, raw as NetMsg));
    conn.on('close', () => {
      this.conns.delete(conn.peer);
      if (this.isHost) {
        this.players = this.players.filter((p) => p.peerId !== conn.peer);
        this.reseat();
        this.broadcastRoster();
      } else {
        this.events.onError?.('Disconnected from host');
      }
    });
  }

  private onMsg(conn: DataConnection, msg: NetMsg) {
    if (!msg || typeof msg !== 'object' || !('t' in msg)) return;

    switch (msg.t) {
      case 'join': {
        if (!this.isHost) return;
        if (msg.v !== NET_VERSION) {
          this.send(conn, { t: 'error', reason: 'Version mismatch — refresh the page' });
          return;
        }
        if (this.started) {
          this.send(conn, { t: 'error', reason: 'Race already started' });
          return;
        }
        if (this.players.length >= MAX_PLAYERS) {
          this.send(conn, { t: 'error', reason: 'Room full (10/10)' });
          return;
        }
        const seat = this.nextSeat();
        this.players.push({
          peerId: conn.peer,
          name: (msg.name || 'Racer').slice(0, 12),
          seat,
          ready: true,
        });
        this.send(conn, {
          t: 'welcome',
          v: NET_VERSION,
          you: conn.peer,
          host: this.localPeerId,
          room: this.room,
          players: this.players,
        });
        this.broadcastRoster();
        break;
      }
      case 'welcome': {
        this.players = msg.players;
        this.localPeerId = msg.you;
        this.room = msg.room;
        const me = this.players.find((p) => p.peerId === msg.you);
        this.localSeat = me?.seat ?? 0;
        this.events.onStatus?.(`Joined room ${this.room}`);
        this.events.onRoster?.(this.players, this.role, this.room);
        break;
      }
      case 'roster': {
        this.players = msg.players;
        const me = this.players.find((p) => p.peerId === this.localPeerId);
        if (me) this.localSeat = me.seat;
        this.events.onRoster?.(this.players, this.role, this.room);
        break;
      }
      case 'start': {
        this.started = true;
        this.events.onStart?.(msg.seats, msg.names);
        break;
      }
      case 'input': {
        if (!this.isHost) return;
        this.remoteInputs.set(msg.input.seat, msg.input);
        break;
      }
      case 'state': {
        if (!this.isClient) return;
        this.lastState = { seq: msg.seq, time: msg.time, phase: msg.phase, karts: msg.karts };
        this.events.onState?.(msg.seq, msg.time, msg.phase, msg.karts);
        break;
      }
      case 'error': {
        this.events.onError?.(msg.reason);
        break;
      }
      default:
        break;
    }
  }

  private nextSeat(): number {
    const used = new Set(this.players.map((p) => p.seat));
    for (let i = 0; i < MAX_PLAYERS; i++) if (!used.has(i)) return i;
    return this.players.length;
  }

  private reseat() {
    this.players.forEach((p, i) => { p.seat = i; });
    if (this.isHost) this.localSeat = 0;
  }

  private broadcastRoster() {
    this.broadcast({ t: 'roster', players: this.players });
    this.events.onRoster?.(this.players, this.role, this.room);
  }

  private broadcast(msg: NetMsg) {
    for (const c of this.conns.values()) this.send(c, msg);
  }

  private send(conn: DataConnection, msg: NetMsg) {
    try {
      if (conn.open) conn.send(msg);
    } catch {
      /* ignore transient */
    }
  }
}

/** Singleton used by Menus + Race. */
export const net = new NetSession();
