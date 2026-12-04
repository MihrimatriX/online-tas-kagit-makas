import { describe, expect, it } from "vitest";
import { buildTournamentPhases, createInitialPhaseMatches } from "../src/tournament/bracket.service.js";
import { assignWinner, isValidMove, registerMove, resetMatch, startMatch } from "../src/tournament/match.service.js";
import { fakePlayers } from "./helpers.js";

function freshMatch() {
  const match = createInitialPhaseMatches(fakePlayers(2), buildTournamentPhases(2)[0], "t")[0];
  startMatch(match);
  return match;
}

describe("registerMove", () => {
  it("applies rock-paper-scissors rules, draws and first-to-N", () => {
    const match = freshMatch();
    const [p1, p2] = [match.player1.id, match.player2.id];
    registerMove(match, p1, "rock", 2);
    expect(() => registerMove(match, p1, "paper", 2)).toThrow(/kilitli/);
    registerMove(match, p2, "scissors", 2);
    expect(match.rounds[0].winner).toBe(p1);

    registerMove(match, p1, "paper", 2);
    registerMove(match, p2, "paper", 2);
    expect(match.rounds[1].winner).toBeNull();

    registerMove(match, p1, "scissors", 2);
    const result = registerMove(match, p2, "paper", 2);
    expect(result.isMatchComplete).toBe(true);
    expect(match.status).toBe("finished");
    expect(match.winner?.id).toBe(p1);
    expect(match.loser?.id).toBe(p2);
  });

  it("rejects outsiders, moves during countdown and moves outside play", () => {
    const match = freshMatch();
    expect(() => registerMove(match, "intruder", "rock", 3)).toThrow(/oyuncusu değilsin/);

    match.countdownEndsAt = new Date(Date.now() + 60_000).toISOString();
    expect(() => registerMove(match, match.player1.id, "rock", 3)).toThrow(/Geri sayım/);

    match.countdownEndsAt = null;
    assignWinner(match, match.player2.id);
    expect(() => registerMove(match, match.player1.id, "rock", 3)).toThrow(/oynanmıyor/);
  });
});

describe("match helpers", () => {
  it("validates moves", () => {
    expect(["rock", "paper", "scissors"].every(isValidMove)).toBe(true);
    expect([null, "lizard", 1, {}].some(isValidMove)).toBe(false);
  });

  it("assignWinner refuses players outside the match", () => {
    expect(() => assignWinner(freshMatch(), "nobody")).toThrow(/Kazanan/);
  });

  it("resetMatch returns the match to a clean waiting state", () => {
    const match = freshMatch();
    registerMove(match, match.player1.id, "rock", 1);
    registerMove(match, match.player2.id, "scissors", 1);
    resetMatch(match);
    expect(match).toMatchObject({ status: "waiting", winner: null, rounds: [], pendingMoves: {} });
    expect(match.player1.score + match.player2.score).toBe(0);
  });
});
