import { useEffect, useState } from "react";
import { moveLabels } from "../../lib/format";
import { peekProfileId } from "../../lib/profile";
import { getJson } from "../../lib/transport";
import type { PublicProfile } from "../../types";

interface LeaderboardResponse {
  players: PublicProfile[];
  minMatches: number;
}

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; board: LeaderboardResponse; me: PublicProfile | null };

export function Leaderboard() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const profileId = peekProfileId();
    Promise.all([
      getJson<LeaderboardResponse>("/api/leaderboard?limit=10"),
      profileId ? getJson<PublicProfile>(`/api/profiles/${encodeURIComponent(profileId)}`) : Promise.resolve(null)
    ])
      .then(([board, me]) => {
        if (!cancelled) setState({ status: "ready", board: board ?? { players: [], minMatches: 3 }, me });
      })
      .catch(() => !cancelled && setState({ status: "error" }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") return null;
  if (state.status === "error") return null; // the lobby flow matters more; stay out of the way

  const { board, me } = state;
  const myId = me?.id;

  return (
    <section aria-labelledby="leaderboard-title" className="leaderboard card">
      <h2 className="leaderboard__title" id="leaderboard-title">
        Liderlik tablosu
      </h2>

      {me ? (
        <dl className="leaderboard__me">
          <div>
            <dt>Puanın</dt>
            <dd>{me.rating}</dd>
          </div>
          <div>
            <dt>Galibiyet</dt>
            <dd>
              {me.wins}/{me.matches}
            </dd>
          </div>
          <div>
            <dt>Şampiyonluk</dt>
            <dd>{me.championships}</dd>
          </div>
          {me.favoriteMove ? (
            <div>
              <dt>En sevdiğin</dt>
              <dd>{moveLabels[me.favoriteMove]}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {board.players.length === 0 ? (
        <p className="hint">
          Henüz sıralamada kimse yok. Turnuva bitince en az {board.minMatches} maç oynayanlar burada görünür.
        </p>
      ) : (
        <ol className="leaderboard__list">
          {board.players.map((player, index) => (
            <li className={player.id === myId ? "is-me" : undefined} key={player.id}>
              <span className="leaderboard__rank">{index + 1}</span>
              <span className="leaderboard__name">{player.name}</span>
              <span className="leaderboard__meta">
                %{player.winRate} · {player.matches} maç
              </span>
              <span className="leaderboard__rating">{player.rating}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
