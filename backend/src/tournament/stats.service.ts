import { createHash, timingSafeEqual } from "node:crypto";
import type { MemoryStore } from "../state/memory-store.js";
import { nowIso } from "./bracket.service.js";
import type { Match, Move, Player, Profile, ProfileClaim, PublicProfile, Tournament } from "./tournament.types.js";

export const STARTING_RATING = 1000;
export const RATING_K = 32;
/** Profiles need this many rated-or-not finished matches before they appear on the leaderboard. */
export const LEADERBOARD_MIN_MATCHES = 3;

/** A claim captured when the tournament was seeded; the name is the one used in that lobby. */
export interface SeededClaim extends ProfileClaim {
  name: string;
}

export function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

/**
 * Policy switches for builds that are not the public server. The browser-only demo turns
 * `rateBots` on so a solo player still has rated opponents; the real server never does.
 */
export const statsPolicy = { rateBots: false };

const encoder = new TextEncoder();

function sameHash(a: string, b: string) {
  // Byte views of the hex strings: equal hashes have equal lengths, and no Buffer is needed.
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Links a joining player to a browser identity. Unknown ids are accepted (the profile is only
 * created once a tournament finishes); a known id with the wrong secret is refused, so a public
 * id from the leaderboard can't be used to play under someone else's stats.
 */
export function claimProfile(store: MemoryStore, id: string, secret: string): ProfileClaim | null {
  const secretHash = hashSecret(secret);
  const existing = store.profiles.get(id);
  if (existing && !sameHash(existing.secretHash, secretHash)) return null;
  return { id, secretHash };
}

/** Snapshot of who plays under which profile, taken at seeding (players may leave later). */
export function captureClaims(players: Player[]): Record<string, SeededClaim> {
  const claims: Record<string, SeededClaim> = {};
  for (const player of players) {
    if (!player.profile || (player.isTest && !statsPolicy.rateBots)) continue;
    claims[player.id] = { ...player.profile, name: player.name };
  }
  return claims;
}

export function expectedScore(rating: number, opponentRating: number) {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

/** Elo update for one decided match; returns the new [winner, loser] ratings. */
export function eloUpdate(winnerRating: number, loserRating: number, k = RATING_K): [number, number] {
  const delta = Math.round(k * (1 - expectedScore(winnerRating, loserRating)));
  return [winnerRating + delta, loserRating - delta];
}

function emptyProfile(claim: SeededClaim, now: string): Profile {
  return {
    id: claim.id,
    secretHash: claim.secretHash,
    name: claim.name,
    rating: STARTING_RATING,
    matches: 0,
    wins: 0,
    losses: 0,
    roundsWon: 0,
    roundsLost: 0,
    tournaments: 0,
    championships: 0,
    moves: { rock: 0, paper: 0, scissors: 0 },
    createdAt: now,
    updatedAt: now
  };
}

function tournamentMatches(store: MemoryStore, tournament: Tournament) {
  const order = new Map(tournament.phases.map((phase) => [phase.id, phase.phaseIndex]));
  return Array.from(store.matches.values())
    .filter((match) => match.tournamentId === tournament.id)
    .sort((a, b) => (order.get(a.phaseId) ?? 0) - (order.get(b.phaseId) ?? 0) || a.matchNumber - b.matchNumber);
}

/**
 * Writes a finished tournament into player profiles, exactly once. Only the final result of each
 * match counts, so admin re-assignments and restarts during the event never double count.
 *
 * - Played-out matches (`finished`) count for wins, losses, rounds, moves and rating.
 * - Walkovers and BYEs count for neither side: nobody earned or lost them at the table.
 * - Rating changes only when both sides are distinct profiles (bots and guests are unrated).
 */
export function recordTournamentStats(store: MemoryStore, tournament: Tournament) {
  if (tournament.statsRecorded || tournament.status !== "finished") return [];
  tournament.statsRecorded = true;

  const claims = store.profileClaims.get(tournament.id) ?? {};
  store.profileClaims.delete(tournament.id);
  const now = nowIso();
  const touched = new Map<string, Profile>();

  const profileFor = (playerId: string) => {
    const claim = claims[playerId];
    if (!claim) return undefined;
    let profile = store.profiles.get(claim.id);
    if (!profile) {
      profile = emptyProfile(claim, now);
      store.profiles.set(profile.id, profile);
    } else if (!sameHash(profile.secretHash, claim.secretHash)) {
      return undefined; // someone else created this id first, after the claim was made
    }
    if (!touched.has(profile.id)) {
      profile.name = claim.name;
      profile.tournaments += 1;
      touched.set(profile.id, profile);
    }
    return profile;
  };

  for (const playerId of Object.keys(claims)) profileFor(playerId);
  if (tournament.champion) {
    const champion = profileFor(tournament.champion.id);
    if (champion) champion.championships += 1;
  }

  for (const match of tournamentMatches(store, tournament)) {
    if (match.status !== "finished" || match.isBye || !match.winner) continue;
    applyMatch(match, profileFor(match.player1.id), profileFor(match.player2.id));
  }

  for (const profile of touched.values()) profile.updatedAt = now;
  return Array.from(touched.values());
}

function applyMatch(match: Match, p1?: Profile, p2?: Profile) {
  // Two tabs of one browser met each other: nothing to learn from that.
  if (p1 && p2 && p1.id === p2.id) return;
  const p1Won = match.winner?.id === match.player1.id;

  const sides: [Profile | undefined, boolean, "p1Move" | "p2Move", string][] = [
    [p1, p1Won, "p1Move", match.player1.id],
    [p2, !p1Won, "p2Move", match.player2.id]
  ];
  for (const [profile, won, moveKey, playerId] of sides) {
    if (!profile) continue;
    profile.matches += 1;
    if (won) profile.wins += 1;
    else profile.losses += 1;
    for (const round of match.rounds) {
      profile.moves[round[moveKey]] += 1;
      if (round.winner === playerId) profile.roundsWon += 1;
      else if (round.winner) profile.roundsLost += 1;
    }
  }

  if (p1 && p2) {
    const [winner, loser] = p1Won ? [p1, p2] : [p2, p1];
    [winner.rating, loser.rating] = eloUpdate(winner.rating, loser.rating);
  }
}

export function toPublicProfile(profile: Profile): PublicProfile {
  const { secretHash: _hash, moves, createdAt: _created, ...rest } = profile;
  const favorite = (Object.entries(moves) as [Move, number][]).sort((a, b) => b[1] - a[1])[0];
  return {
    ...rest,
    winRate: profile.matches ? Math.round((profile.wins / profile.matches) * 100) : 0,
    favoriteMove: favorite && favorite[1] > 0 ? favorite[0] : null
  };
}

export function leaderboard(store: MemoryStore, limit = 20) {
  return Array.from(store.profiles.values())
    .filter((profile) => profile.matches >= LEADERBOARD_MIN_MATCHES)
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.updatedAt.localeCompare(b.updatedAt))
    .slice(0, limit)
    .map(toPublicProfile);
}
