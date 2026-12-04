import { afterEach, describe, expect, it } from "vitest";
import {
  advanceTournament,
  assignMatchWinner,
  forfeitPlayer,
  pauseTournament,
  resetForNewTournament,
  restartMatch,
  resumeTournament,
  seedTournament,
  startTournament,
  unseedTournament
} from "../src/tournament/flow.service.js";
import { getCurrentPhase } from "../src/tournament/phase.service.js";
import { clearAllTimers } from "../src/tournament/timer.service.js";
import { fakeContext, lobbyWith, phaseMatches, playOut } from "./helpers.js";

afterEach(() => clearAllTimers());

describe("tournament flow", () => {
  it("runs a 4-player tournament through pause, result change, final and reset", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 4);
    const tournament = seedTournament(context, lobby);
    expect(() => context.store.joinLobby("late", lobby.code, "Late"), "no joins once paired").toThrow(/başladı/);

    startTournament(context, lobby, tournament);
    const semis = phaseMatches(context, tournament);
    expect(semis.every((match) => match.status === "playing")).toBe(true);

    // Regression: results decided during a pause never completed the phase.
    pauseTournament(context, lobby, tournament);
    semis.forEach((match) => assignMatchWinner(context, lobby, tournament, match.id, match.player2.id));
    expect(getCurrentPhase(tournament).status).toBe("active");
    resumeTournament(context, lobby, tournament);
    expect(getCurrentPhase(tournament).status).toBe("completed");

    // Regression: changing a result after completion advanced the stale winner.
    assignMatchWinner(context, lobby, tournament, semis[0].id, semis[0].player1.id);
    advanceTournament(context, lobby, tournament);
    const [final] = phaseMatches(context, tournament);
    expect(final.phaseKey).toBe("final");
    expect(final.status, "advancing starts the next round").toBe("playing");
    expect([final.player1.id, final.player2.id]).toContain(semis[0].player1.id);
    expect(lobby.players.find((player) => player.id === semis[0].player2.id)?.isEliminated).toBe(true);

    playOut(context, final);
    advanceTournament(context, lobby, tournament);
    expect(tournament.status).toBe("finished");
    expect(lobby.status).toBe("finished");
    expect(tournament.champion?.id).toBe(final.player1.id);

    resetForNewTournament(context, lobby, tournament);
    expect(lobby.tournamentId).toBeNull();
    expect(lobby.status).toBe("waiting");
    expect(lobby.players.every((player) => !player.isEliminated && player.isReady === Boolean(player.isTest))).toBe(true);
    expect(context.store.matches.size).toBe(0);
  });

  it("restarts a match reset during a pause when the tournament resumes", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    const tournament = seedTournament(context, lobby);
    startTournament(context, lobby, tournament);
    const [match] = phaseMatches(context, tournament);
    pauseTournament(context, lobby, tournament);
    restartMatch(context, lobby, tournament, match.id);
    expect(match.status).toBe("waiting");
    resumeTournament(context, lobby, tournament);
    expect(match.status).toBe("playing");
  });

  it("hands matches to the opponent when a player is kicked or leaves", () => {
    const context = fakeContext();
    const lobby = lobbyWith(context, 4);
    const tournament = seedTournament(context, lobby);
    const [first] = phaseMatches(context, tournament);

    context.store.removePlayer(lobby.id, first.player1.id);
    forfeitPlayer(context, lobby, first.player1.id, "kicked");
    expect(first.status).toBe("walkover");
    expect(first.winner?.id).toBe(first.player2.id);
    expect(context.store.validateReconnect(lobby.code, first.player1.id, "anything")).toBeNull();

    unseedTournament(context, lobby, tournament);
    expect(lobby.players).toHaveLength(3);
    expect(context.store.tournaments.size).toBe(0);

    const next = seedTournament(context, lobby);
    startTournament(context, lobby, next);
    phaseMatches(context, next)
      .filter((match) => match.status === "playing")
      .forEach((match) => playOut(context, match));
    expect(getCurrentPhase(next).status).toBe("completed");
    const leaver = phaseMatches(context, next).find((match) => !match.isBye)!.winner!;
    context.store.removePlayer(lobby.id, leaver.id);
    advanceTournament(context, lobby, next);
    const [final] = phaseMatches(context, next);
    expect(final.status).toBe("walkover");
    expect(final.winner?.id).not.toBe(leaver.id);
  });
});
