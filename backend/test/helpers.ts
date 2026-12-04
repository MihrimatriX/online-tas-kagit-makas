import type { Server } from "socket.io";
import type { SocketContext } from "../src/socket/socket.types.js";
import { MemoryStore } from "../src/state/memory-store.js";
import { nowIso } from "../src/tournament/bracket.service.js";
import { processMove } from "../src/tournament/flow.service.js";
import { getCurrentPhase, getPhaseMatches } from "../src/tournament/phase.service.js";
import type { Match, Player, Tournament } from "../src/tournament/tournament.types.js";

export function fakeContext(): SocketContext {
  const io = { to: () => ({ emit() {} }), sockets: { sockets: new Map() } } as unknown as Server;
  return { io, store: new MemoryStore() };
}

export function lobbyWith(context: SocketContext, count: number) {
  const { lobby } = context.store.createLobby("s0", "P0");
  for (let i = 1; i < count; i += 1) context.store.joinLobby(`s${i}`, lobby.code, `P${i}`);
  lobby.players.forEach((player) => (player.isReady = true));
  lobby.settings.countdownSeconds = 0;
  return lobby;
}

export function phaseMatches(context: SocketContext, tournament: Tournament) {
  return getPhaseMatches(getCurrentPhase(tournament), context.store.matches);
}

/** Plays rounds where player1 always wins until the match is over. */
export function playOut(context: SocketContext, match: Match) {
  while (match.status === "playing") {
    match.countdownEndsAt = null; // skip the reveal pause between rounds
    processMove(context, match.id, match.player1.id, "rock");
    processMove(context, match.id, match.player2.id, "scissors");
  }
}

export function fakePlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: `P${index}`,
    socketId: null,
    isReady: true,
    isAdmin: index === 0,
    isEliminated: false,
    connectionStatus: "online" as const,
    createdAt: nowIso()
  }));
}
