import { afterEach, describe, expect, it } from "vitest";
import { hydrateStore, serializeStore } from "../src/state/persist.js";
import { MemoryStore } from "../src/state/memory-store.js";
import {
  advanceTournament,
  assignMatchWinner,
  forfeitPlayer,
  resetForNewTournament,
  seedTournament,
  startTournament
} from "../src/tournament/flow.service.js";
import {
  claimProfile,
  eloUpdate,
  LEADERBOARD_MIN_MATCHES,
  leaderboard,
  recordTournamentStats,
  STARTING_RATING,
  statsPolicy,
  toPublicProfile
} from "../src/tournament/stats.service.js";
import { clearAllTimers } from "../src/tournament/timer.service.js";
import type { Lobby } from "../src/tournament/tournament.types.js";
import { fakeContext, lobbyWith, phaseMatches, playOut } from "./helpers.js";

afterEach(() => clearAllTimers());

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const secret = (n: number) => `secret-${n}-xxxxxxxxxxxxxxxx`;

function withProfiles(context: ReturnType<typeof fakeContext>, lobby: Lobby, only?: number[]) {
  lobby.players.forEach((player, index) => {
    if (only && !only.includes(index)) return;
    player.profile = claimProfile(context.store, uuid(index), secret(index))!;
  });
}

/** Seeds, starts and plays every round out (player1 always wins), crowning a champion. */
function runTournament(context: ReturnType<typeof fakeContext>, lobby: Lobby) {
  const tournament = seedTournament(context, lobby);
  startTournament(context, lobby, tournament);
  while (tournament.status !== "finished") {
    phaseMatches(context, tournament)
      .filter((match) => match.status === "playing")
      .forEach((match) => playOut(context, match));
    advanceTournament(context, lobby, tournament);
  }
  return tournament;
}

describe("eloUpdate", () => {
  it("moves equal ratings by half of K and is zero-sum", () => {
    expect(eloUpdate(1000, 1000)).toEqual([1016, 984]);
    const [winner, loser] = eloUpdate(1200, 900);
    expect(winner - 1200).toBe(900 - loser);
  });

  it("rewards upsets more than expected wins", () => {
    const upset = eloUpdate(900, 1200)[0] - 900;
    const expected = eloUpdate(1200, 900)[0] - 1200;
    expect(upset).toBeGreaterThan(expected);
  });
});

describe("claimProfile", () => {
  it("accepts new ids and refuses a known id with the wrong secret", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    withProfiles(context, lobby);
    runTournament(context, lobby);

    expect(claimProfile(context.store, uuid(0), secret(0))).not.toBeNull();
    expect(claimProfile(context.store, uuid(0), "someone-elses-secret!!")).toBeNull();
    expect(claimProfile(context.store, uuid(99), secret(99))).not.toBeNull();
  });
});

describe("recordTournamentStats", () => {
  it("records a finished 4-player tournament once, with rating, rounds and moves", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 4);
    withProfiles(context, lobby);
    const tournament = runTournament(context, lobby);

    const profiles = Array.from(context.store.profiles.values());
    expect(profiles).toHaveLength(4);
    expect(profiles.every((profile) => profile.tournaments === 1)).toBe(true);

    const championProfileId = lobby.players.find((p) => p.id === tournament.champion!.id)!.profile!.id;
    const champion = context.store.profiles.get(championProfileId)!;
    expect(champion).toMatchObject({ championships: 1, matches: 2, wins: 2, losses: 0 });
    expect(champion.rating).toBeGreaterThan(STARTING_RATING);
    expect(champion.roundsWon).toBe(2 * lobby.settings.winningScore);
    expect(champion.moves.rock).toBe(2 * lobby.settings.winningScore);

    const totalRating = profiles.reduce((sum, profile) => sum + profile.rating, 0);
    expect(totalRating).toBe(4 * STARTING_RATING);

    // Recording again (e.g. a restored timer crowning twice) must not count twice.
    expect(tournament.statsRecorded).toBe(true);
    expect(recordTournamentStats(context.store, tournament)).toEqual([]);
    expect(champion.tournaments).toBe(1);
  });

  it("counts only the final result after an admin overrides a winner", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    withProfiles(context, lobby);
    const tournament = seedTournament(context, lobby);
    startTournament(context, lobby, tournament);
    const [final] = phaseMatches(context, tournament);
    playOut(context, final);
    assignMatchWinner(context, lobby, tournament, final.id, final.player2.id);
    advanceTournament(context, lobby, tournament);

    const p2 = context.store.profiles.get(lobby.players.find((p) => p.id === final.player2.id)!.profile!.id)!;
    expect(p2).toMatchObject({ wins: 1, losses: 0, championships: 1, matches: 1 });
  });

  it("ignores walkovers, bots and guests without a profile", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 4);
    withProfiles(context, lobby, [0, 1, 2]); // player 3 is a guest
    const tournament = seedTournament(context, lobby);
    const [first] = phaseMatches(context, tournament);
    const leaver = first.player1.id;
    context.store.removePlayer(lobby.id, leaver);
    forfeitPlayer(context, lobby, leaver, "left");
    startTournament(context, lobby, tournament);
    while (tournament.status !== "finished") {
      phaseMatches(context, tournament)
        .filter((match) => match.status === "playing")
        .forEach((match) => playOut(context, match));
      advanceTournament(context, lobby, tournament);
    }

    const profiles = Array.from(context.store.profiles.values());
    expect(profiles).toHaveLength(3); // the guest got none
    const totalMatches = profiles.reduce((sum, profile) => sum + profile.matches, 0);
    // 3 decided matches in a 4-player bracket, minus the walkover; the guest's sides don't count.
    expect(totalMatches).toBeLessThanOrEqual(4);
    expect(profiles.every((profile) => profile.tournaments === 1)).toBe(true);
  });

  it("rates bots with a profile only when the demo policy asks for it", () => {
    for (const rateBots of [false, true]) {
      statsPolicy.rateBots = rateBots;
      try {
        const context = fakeContext();
        const lobby = lobbyWith(context, 2);
        withProfiles(context, lobby);
        lobby.players[1].isTest = true;
        runTournament(context, lobby);
        expect(context.store.profiles.size).toBe(rateBots ? 2 : 1);
      } finally {
        statsPolicy.rateBots = false;
      }
    }
  });

  it("drops claims when a tournament is thrown away before it finishes", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    withProfiles(context, lobby);
    const tournament = seedTournament(context, lobby);
    expect(context.store.profileClaims.has(tournament.id)).toBe(true);
    startTournament(context, lobby, tournament);
    tournament.status = "finished"; // pretend; reset clears without recording
    tournament.statsRecorded = true;
    resetForNewTournament(context, lobby, tournament);
    expect(context.store.profileClaims.size).toBe(0);
    expect(context.store.profiles.size).toBe(0);
  });
});

describe("leaderboard", () => {
  it("lists profiles with enough matches, best rating first, without secrets", () => {
    const context = fakeContext();
    for (let i = 0; i < LEADERBOARD_MIN_MATCHES; i += 1) {
      const lobby = lobbyWith(context, 2);
      withProfiles(context, lobby);
      runTournament(context, lobby);
      context.store.deleteLobby(lobby.id);
    }
    const board = leaderboard(context.store);
    expect(board).toHaveLength(2);
    // Seeding shuffles, so who wins each duel is random; the order must still follow rating.
    expect(board[0].rating).toBeGreaterThanOrEqual(board[1].rating);
    expect(board[0].wins).toBeGreaterThanOrEqual(2);
    expect(board[0]).not.toHaveProperty("secretHash");
    expect(board[0]).not.toHaveProperty("moves");
    expect(board[0].winRate).toBe(Math.round((board[0].wins / board[0].matches) * 100));
    expect(board.every((entry) => entry.matches === LEADERBOARD_MIN_MATCHES)).toBe(true);
  });

  it("survives a persist round-trip", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    withProfiles(context, lobby);
    runTournament(context, lobby);

    const restored = new MemoryStore();
    hydrateStore(restored, JSON.parse(JSON.stringify(serializeStore(context.store))));
    expect(Array.from(restored.profiles.values()).map(toPublicProfile)).toEqual(
      Array.from(context.store.profiles.values()).map(toPublicProfile)
    );
  });

  it("never sends profile claims to clients", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    withProfiles(context, lobby);
    const snapshot = context.store.buildSnapshot(lobby.id);
    expect(snapshot.lobby.players.every((player) => !("profile" in player))).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain(lobby.players[0].profile!.secretHash);
  });
});
