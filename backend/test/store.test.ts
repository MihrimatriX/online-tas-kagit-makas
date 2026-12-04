import { describe, expect, it } from "vitest";
import { MemoryStore } from "../src/state/memory-store.js";
import { hydrateStore, serializeStore } from "../src/state/persist.js";
import { IDLE_LOBBY_MS, sweepIdleLobbies } from "../src/tournament/presence.service.js";
import type { Lobby } from "../src/tournament/tournament.types.js";
import { fakeContext } from "./helpers.js";

describe("MemoryStore", () => {
  it("enforces unique names (case-insensitive) and a 64 player cap", () => {
    const store = new MemoryStore();
    const { lobby } = store.createLobby("s1", "Admin");
    expect(() => store.joinLobby("s2", lobby.code, "admin")).toThrow(/isim/);
    for (let i = 0; i < 63; i += 1) store.joinLobby(`x${i}`, lobby.code, `P${i}`);
    expect(lobby.players).toHaveLength(64);
    expect(() => store.joinLobby("overflow", lobby.code, "Nope")).toThrow(/dolu/);
  });

  it("ignores a stale tab's disconnect and promotes a new admin", () => {
    const context = fakeContext();
    const { lobby, player } = context.store.createLobby("old-tab", "Admin");
    context.store.attachSession("new-tab", lobby.id, player.id);
    context.store.removeSession("old-tab");
    expect(player.connectionStatus).toBe("online");
    context.store.removeSession("new-tab");
    expect(player.connectionStatus).toBe("offline");

    const guest = context.store.joinLobby("g", lobby.code, "Guest").player;
    expect(context.store.promoteAdmin(lobby.id)?.id).toBe(guest.id);
    expect(lobby.adminPlayerId).toBe(guest.id);
  });

  it("never leaks socket ids or reconnect tokens in snapshots", () => {
    const store = new MemoryStore();
    const { lobby } = store.createLobby("s", "Admin");
    const snapshot = store.buildSnapshot(lobby.id);
    for (const player of snapshot.lobby.players) {
      expect(player).not.toHaveProperty("socketId");
      expect(player).not.toHaveProperty("reconnectToken");
    }
  });

  it("locks rules once a tournament exists", () => {
    const store = new MemoryStore();
    const { lobby } = store.createLobby("s1", "Admin");
    store.updateRoom(lobby.id, { name: "Final Odası", winningScore: 2, moveSeconds: 8, countdownSeconds: 0, autoAdvance: true });
    expect(lobby.settings).toEqual({ winningScore: 2, moveSeconds: 8, countdownSeconds: 0, autoAdvance: true });
    lobby.tournamentId = "locked";
    expect(() => store.updateRoom(lobby.id, { winningScore: 5 })).toThrow(/kilit/);
    store.updateRoom(lobby.id, { name: "Yayın", overlayEnabled: false, autoAdvance: false });
    expect(lobby.overlayEnabled).toBe(false);
  });
});

describe("idle sweep", () => {
  it("removes lobbies only after the idle window", () => {
    const context = fakeContext();
    const { lobby } = context.store.createLobby("s", "Gone");
    context.store.removeSession("s");
    sweepIdleLobbies(context, Date.parse(lobby.lastActiveAt) + 1000);
    expect(context.store.lobbies.has(lobby.id)).toBe(true);
    sweepIdleLobbies(context, Date.parse(lobby.lastActiveAt) + IDLE_LOBBY_MS + 1);
    expect(context.store.lobbies.has(lobby.id)).toBe(false);
    expect(context.store.findLobbyByCode(lobby.code)).toBeNull();
  });
});

describe("persist", () => {
  it("round-trips and fills defaults for legacy payloads", () => {
    const store = new MemoryStore();
    const { lobby, player } = store.createLobby("s1", "Admin");
    store.joinLobby("s2", lobby.code, "Guest");
    const payload = serializeStore(store);
    const legacy = payload.lobbies[0] as Partial<Lobby>;
    delete legacy.settings;
    delete legacy.lastActiveAt;
    legacy.name = "";

    const restored = new MemoryStore();
    hydrateStore(restored, payload);
    const found = restored.findLobbyByCode(lobby.code)!;
    expect(found.players).toHaveLength(2);
    expect(found.name).toBe("Taş Kağıt Makas");
    expect(found.settings.winningScore).toBe(3);
    expect(found.lastActiveAt).toBeTruthy();
    expect(found.players.every((p) => p.connectionStatus === "offline" && p.socketId === null)).toBe(true);
    expect(found.players.find((p) => p.id === player.id)?.reconnectToken).toBe(player.reconnectToken);
  });
});
