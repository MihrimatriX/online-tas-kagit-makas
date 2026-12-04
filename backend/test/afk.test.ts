import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedTournament, startTournament } from "../src/tournament/flow.service.js";
import { FORFEIT_AFTER_MISSES, timeoutAction } from "../src/tournament/match.service.js";
import { clearAllTimers } from "../src/tournament/timer.service.js";
import { fakeContext, lobbyWith, phaseMatches } from "./helpers.js";

describe("timeoutAction", () => {
  it("forgives a single miss", () => {
    expect(timeoutAction(1, true)).toBe("random_move");
    expect(timeoutAction(1, false)).toBe("random_move");
  });

  it("forfeits offline players sooner than online ones", () => {
    expect(timeoutAction(FORFEIT_AFTER_MISSES.offline, false)).toBe("forfeit_match");
    expect(timeoutAction(FORFEIT_AFTER_MISSES.offline, true)).toBe("random_move");
    expect(timeoutAction(FORFEIT_AFTER_MISSES.online, true)).toBe("forfeit_match");
  });
});

describe("AFK handling in a live match", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    clearAllTimers();
    vi.useRealTimers();
  });

  function startDuel() {
    const context = fakeContext();
    const lobby = lobbyWith(context, 2);
    lobby.settings.winningScore = 5;
    const tournament = seedTournament(context, lobby);
    startTournament(context, lobby, tournament);
    const [match] = phaseMatches(context, tournament);
    return { context, lobby, match };
  }

  it("hands the match to the opponent once a disconnected player misses twice", () => {
    const { lobby, match } = startDuel();
    const gone = lobby.players.find((player) => player.id === match.player2.id)!;
    gone.connectionStatus = "offline";

    const roundMs = (lobby.settings.moveSeconds + 5) * 1000;
    for (let i = 0; i < 4 && match.status === "playing"; i += 1) vi.advanceTimersByTime(roundMs);

    expect(match.status).toBe("walkover");
    expect(match.winner?.id).toBe(match.player1.id);
    expect(match.rounds).toHaveLength(1); // only the first, forgiven miss was played out
  });

  it("keeps the match alive with random moves when both players are away", () => {
    const { lobby, match } = startDuel();
    lobby.players.forEach((player) => (player.connectionStatus = "offline"));

    vi.advanceTimersByTime((lobby.settings.moveSeconds + 5) * 1000 * 3);
    expect(match.status === "playing" || match.status === "finished").toBe(true);
    expect(match.rounds.length).toBeGreaterThanOrEqual(2);
  });
});
