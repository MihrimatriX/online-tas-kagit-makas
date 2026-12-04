import { FormEvent, useState } from "react";
import { MoveIcon } from "../components/MoveIcon";
import { Leaderboard } from "../components/stats/Leaderboard";
import { IS_DEMO } from "../lib/env";
import { Move } from "../types";

interface LandingPageProps {
  initialCode?: string;
  connected: boolean;
  restoring: boolean;
  /** `rivals` is only used by the demo: how many bots to seat right after the lobby opens. */
  onCreateLobby: (name: string, rivals?: number) => void;
  onJoinLobby: (name: string, lobbyCode: string) => void;
  onJoinRandomLobby: (name: string) => void;
}

const NAME_KEY = "rps_last_name";
const REPO_URL = "https://github.com/MihrimatriX/online-tas-kagit-makas";
const POSTER: [Move, string][] = [
  ["rock", "Taş"],
  ["paper", "Kağıt"],
  ["scissors", "Makas"]
];
const DRAW_SIZES = [4, 8, 16];

function rememberedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function LandingPage({ initialCode = "", connected, restoring, onCreateLobby, onJoinLobby, onJoinRandomLobby }: LandingPageProps) {
  const [name, setName] = useState(rememberedName);
  const [code, setCode] = useState(initialCode);
  const [drawSize, setDrawSize] = useState(8);
  const trimmed = name.trim();
  const ready = Boolean(trimmed) && connected && !restoring;

  function withName(action: (name: string) => void) {
    try {
      localStorage.setItem(NAME_KEY, trimmed);
    } catch {
      // ignore
    }
    action(trimmed);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    if (IS_DEMO) withName((value) => onCreateLobby(value, drawSize - 1));
    else if (code.trim()) withName((value) => onJoinLobby(value, code.trim()));
    else withName(onCreateLobby);
  }

  return (
    <main className="landing">
      <header className="landing__bar">
        <Wordmark />
        <span className="landing__tagline">Eleme usulü taş kağıt makas</span>
        {IS_DEMO && <span className="stamp">Demo</span>}
      </header>

      <section className="poster" aria-labelledby="poster-title">
        <h1 className="poster__title" id="poster-title">
          {POSTER.map(([move, label], index) => (
            <span className="poster__line" key={move} style={{ animationDelay: `${index * 90}ms` }}>
              <MoveIcon move={move} size={64} />
              {label}
            </span>
          ))}
        </h1>
        <p className="poster__lede">
          {IS_DEMO
            ? "Eleme tablosunda botlara karşı oyna. Her maç ilk 3 puana kadar sürer, kaybeden elenir, son kalan şampiyon olur."
            : "2 ile 64 kişi arası eleme turnuvası. Lobiyi kur, kodu paylaş. Her maç ilk 3 puana kadar sürer, son kalan şampiyon olur."}
        </p>
        <ol className="poster__steps">
          <li>
            <b>01</b> {IS_DEMO ? "Tablo boyunu seç" : "Lobiyi kur, kodu paylaş"}
          </li>
          <li>
            <b>02</b> Kura çekilir, eşleşmeler belli olur
          </li>
          <li>
            <b>03</b> Hamleni 10 saniyede seç
          </li>
        </ol>
      </section>

      <div className="landing__side">
        <form className="entry" onSubmit={handleSubmit}>
          <h2 className="entry__title">{IS_DEMO ? "Turnuvaya gir" : code ? "Lobiye katıl" : "Oyuna gir"}</h2>
          <label className="field">
            <span className="field__label">Adın</span>
            <input
              autoComplete="nickname"
              autoFocus={!initialCode}
              className="input"
              maxLength={18}
              onChange={(event) => setName(event.target.value)}
              placeholder="Tabloda görünecek ad"
              value={name}
            />
          </label>

          {IS_DEMO ? (
            <fieldset className="choices">
              <legend className="field__label">Tablo</legend>
              <div className="choices__row">
                {DRAW_SIZES.map((size) => (
                  <button aria-pressed={size === drawSize} className="choice" key={size} onClick={() => setDrawSize(size)} type="button">
                    {size} kişi
                  </button>
                ))}
              </div>
            </fieldset>
          ) : (
            <label className="field">
              <span className="field__label">
                Lobi kodu <span className="field__optional">isteğe bağlı</span>
              </span>
              <input
                autoCapitalize="characters"
                autoComplete="off"
                autoFocus={Boolean(initialCode)}
                className="input input--code"
                maxLength={8}
                onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                placeholder="Boşsa yeni lobi"
                spellCheck={false}
                value={code}
              />
            </label>
          )}

          <button className="btn btn--primary btn--lg btn--block" disabled={!ready} type="submit">
            {IS_DEMO ? `${drawSize} kişilik turnuvayı kur` : code.trim() ? `${code.trim()} lobisine katıl` : "Yeni lobi kur"}
          </button>
          {!IS_DEMO && (
            <button className="btn btn--block" disabled={!ready} onClick={() => withName(onJoinRandomLobby)} type="button">
              Açık bir lobiye katıl
            </button>
          )}
          <p className="hint">
            {!connected
              ? "Sunucuya bağlanılıyor…"
              : restoring
                ? "Önceki lobine dönülüyor…"
                : IS_DEMO
                  ? "Rakiplerin bu tarayıcıda oynayan botlar. Sonuçlar ve sıralama yalnızca bu cihazda tutulur."
                  : "Lobiyi kuran kişi turnuvayı yönetir."}
          </p>
          {IS_DEMO && (
            <p className="hint">
              Arkadaşlarınla gerçek zamanlı oynamak için sunucu sürümü gerekir.{" "}
              <a href={REPO_URL} rel="noreferrer" target="_blank">
                Kaynak kod
              </a>
            </p>
          )}
        </form>
        <Leaderboard />
      </div>
    </main>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      RPS<span className="wordmark__slash">/</span>Arena
    </span>
  );
}
