// The browser-only demo (GitHub Pages) runs the real tournament engine from backend/src in the page.
// Only the transport is swapped: a tiny in-memory stand-in for socket.io connects one client socket
// to the same event handlers the Node server registers. State is kept in localStorage, so a reload
// mid-tournament picks up where it left off, and bot opponents carry Elo ratings between tournaments.
import "./process-shim";
import type { Server } from "socket.io";
import { registerAdminEvents } from "../../../backend/src/socket/admin.events";
import { registerPlayerEvents } from "../../../backend/src/socket/player.events";
import type { AppSocket, SocketContext } from "../../../backend/src/socket/socket.types";
import { MemoryStore } from "../../../backend/src/state/memory-store";
import { hydrateStore, serializeStore, type PersistedState } from "../../../backend/src/state/persist";
import { restoreAfterBoot } from "../../../backend/src/tournament/presence.service";
import {
  hashSecret,
  LEADERBOARD_MIN_MATCHES,
  leaderboard,
  statsPolicy,
  toPublicProfile
} from "../../../backend/src/tournament/stats.service";
import type { PublicProfile } from "../../../backend/src/tournament/tournament.types";

type Listener = (...args: any[]) => void;

const STORE_KEY = "rps_demo_store";

/** Bots get a persona name and a stable profile, so the leaderboard has rivals to climb past. */
const RIVALS = [
  "Demir", "Nil", "Kuzey", "Ece", "Bora", "Lale", "Tuna", "Defne", "Çınar", "Ada", "Poyraz", "İpek",
  "Atlas", "Zeynep", "Baran", "Su", "Rüzgar", "Mira", "Kaan", "Duru", "Eymen", "Elif", "Aras", "Asya",
  "Toprak", "Yağmur", "Mert", "Ela", "Doruk", "Nehir", "Umut", "Derin"
];

class Emitter {
  private listeners = new Map<string, Set<Listener>>();

  on(event: string, listener: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return this;
  }

  once(event: string, listener: Listener) {
    const wrapped: Listener = (...args) => {
      this.off(event, wrapped);
      listener(...args);
    };
    return this.on(event, wrapped);
  }

  off(event: string, listener?: Listener) {
    if (listener) this.listeners.get(event)?.delete(listener);
    else this.listeners.delete(event);
    return this;
  }

  protected fire(event: string, ...args: unknown[]) {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}

/** The page's end of the connection: the subset of the socket.io-client API the app uses. */
export class LocalClientSocket extends Emitter {
  connected = false;
  server: LocalServerSocket | null = null;

  constructor(private readonly hub: LocalHub) {
    super();
  }

  connect() {
    if (this.connected) return this;
    this.server = this.hub.accept(this);
    this.connected = true;
    // Async like a real handshake, so listeners attached after `connect()` still hear it.
    setTimeout(() => this.fire("connect"), 0);
    return this;
  }

  disconnect() {
    if (!this.connected) return this;
    this.connected = false;
    this.server?.drop("client namespace disconnect");
    this.fire("disconnect", "io client disconnect");
    return this;
  }

  emit(event: string, payload?: unknown) {
    // Payloads cross the "wire" as JSON, exactly like the network would shape them.
    const wire = payload === undefined ? undefined : JSON.parse(JSON.stringify(payload));
    setTimeout(() => this.server?.receive(event, wire), 0);
    return this;
  }

  /** Server → client delivery. */
  deliver(event: string, payload: unknown) {
    if (!this.connected) return;
    this.fire(event, payload === undefined ? undefined : JSON.parse(JSON.stringify(payload)));
  }

  serverDisconnect() {
    this.connected = false;
    this.fire("disconnect", "io server disconnect");
  }
}

let serial = 0;

/** The server's end: what the backend's event handlers see as `socket`. */
export class LocalServerSocket extends Emitter {
  readonly id = `local_${++serial}`;
  readonly data: Record<string, unknown> = {};
  readonly rooms = new Set<string>();
  readonly handshake = { address: "127.0.0.1", headers: {} as Record<string, string> };

  constructor(
    private readonly hub: LocalHub,
    private readonly client: LocalClientSocket
  ) {
    super();
    this.rooms.add(this.id);
  }

  join(room: string) {
    this.rooms.add(room);
  }

  leave(room: string) {
    this.rooms.delete(room);
  }

  emit(event: string, payload?: unknown) {
    this.client.deliver(event, payload);
    return true;
  }

  receive(event: string, payload: unknown) {
    this.fire(event, payload);
    this.hub.afterEvent();
  }

  disconnect() {
    this.drop("server namespace disconnect");
    this.client.serverDisconnect();
  }

  drop(reason: string) {
    if (!this.hub.sockets.has(this.id)) return;
    this.hub.sockets.delete(this.id);
    this.fire("disconnect", reason);
    this.hub.afterEvent();
  }
}

/** Plays the part of socket.io's `Server`, for the calls the backend makes on it. */
class LocalHub {
  readonly sockets = new Map<string, LocalServerSocket>();
  readonly store = new MemoryStore();
  readonly context: SocketContext;
  private saveTimer: number | undefined;

  constructor() {
    const io = {
      to: (room: string) => ({
        emit: (event: string, payload: unknown) => {
          for (const socket of this.sockets.values()) if (socket.rooms.has(room)) socket.emit(event, payload);
          this.scheduleSave();
        }
      }),
      sockets: { sockets: this.sockets }
    };
    this.context = { io: io as unknown as Server, store: this.store };
    statsPolicy.rateBots = true;
    const fallback = this.store.botName;
    this.store.botName = (n) => RIVALS[n - 1] ?? fallback(n);
    this.load();
    window.addEventListener("pagehide", () => this.save());
  }

  accept(client: LocalClientSocket) {
    const socket = new LocalServerSocket(this, client);
    this.sockets.set(socket.id, socket);
    registerPlayerEvents(socket as unknown as AppSocket, this.context);
    registerAdminEvents(socket as unknown as AppSocket, this.context);
    return socket;
  }

  /** Runs after every handled event: gives freshly added bots a stable, rated profile. */
  afterEvent() {
    for (const lobby of this.store.lobbies.values()) {
      if (lobby.tournamentId) continue;
      for (const bot of lobby.players) {
        if (bot.isTest && !bot.profile) {
          bot.profile = { id: `rival-${bot.name}`, secretHash: hashSecret(`rival:${bot.name}`) };
        }
      }
    }
  }

  private load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as PersistedState;
      if (data.version !== 1) return;
      hydrateStore(this.store, data);
      restoreAfterBoot(this.context);
    } catch {
      localStorage.removeItem(STORE_KEY);
    }
  }

  private scheduleSave() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.save(), 400);
  }

  private save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(serializeStore(this.store)));
    } catch {
      // Private mode or a full quota: the demo still works, it just won't survive a reload.
    }
  }

  api(path: string): unknown {
    const url = new URL(path, "http://local");
    if (url.pathname === "/api/leaderboard") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 100);
      return { players: leaderboard(this.store, limit), minMatches: LEADERBOARD_MIN_MATCHES };
    }
    const profile = url.pathname.match(/^\/api\/profiles\/(.+)$/);
    if (profile) {
      const found = this.store.profiles.get(decodeURIComponent(profile[1]));
      return found ? (toPublicProfile(found) satisfies PublicProfile) : null;
    }
    return null;
  }

  reset() {
    localStorage.removeItem(STORE_KEY);
  }
}

let hub: LocalHub | null = null;

function getHub() {
  hub ??= new LocalHub();
  return hub;
}

export function createLocalSocket() {
  const client = new LocalClientSocket(getHub());
  client.connect();
  return client;
}

/** Answers the two read-only HTTP endpoints the landing page uses. */
export function localApi<T>(path: string): T | null {
  return getHub().api(path) as T | null;
}

/** Wipes the demo's saved lobbies and leaderboard. */
export function resetLocalData() {
  getHub().reset();
}
