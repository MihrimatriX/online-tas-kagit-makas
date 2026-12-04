import { describe, expect, it } from "vitest";
import { buildTournamentPhases, createInitialPhaseMatches, getBracketSize } from "../src/tournament/bracket.service.js";
import { fakePlayers } from "./helpers.js";

describe("bracket", () => {
  it.each([
    [2, 2],
    [3, 4],
    [5, 8],
    [9, 16],
    [33, 64],
    [64, 64]
  ])("%i players use a %i bracket", (players, size) => {
    expect(getBracketSize(players)).toBe(size);
  });

  it("rejects more than 64 players", () => {
    expect(() => getBracketSize(65)).toThrow(/64/);
  });

  it("never pairs two BYEs and every BYE match has a real winner", () => {
    for (let count = 2; count <= 64; count += 1) {
      const size = getBracketSize(count);
      const matches = createInitialPhaseMatches(fakePlayers(count), buildTournamentPhases(size)[0], "t");
      expect(matches).toHaveLength(size / 2);
      for (const match of matches) {
        expect(match.player1.isBye && match.player2.isBye, `BYE-BYE at ${count}`).toBeFalsy();
        if (match.isBye) {
          expect(match.winner && !match.winner.isBye).toBeTruthy();
          expect(match.status).toBe("finished");
        }
      }
    }
  });
});
