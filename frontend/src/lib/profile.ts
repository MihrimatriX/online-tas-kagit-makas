// Anonymous, browser-held identity for stats. The id is public (leaderboard); the secret never
// leaves this browser except to prove ownership when joining a lobby. Clearing site data or
// switching browsers starts a fresh profile.
const KEY = "rps_profile";

export interface ProfileIdentity {
  id: string;
  secret: string;
}

function randomSecret() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function getProfileIdentity(): ProfileIdentity | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as ProfileIdentity | null;
    if (saved?.id && saved.secret) return saved;
    const created = { id: crypto.randomUUID(), secret: randomSecret() };
    localStorage.setItem(KEY, JSON.stringify(created));
    return created;
  } catch {
    // Private mode or no crypto.randomUUID (plain-http LAN): play without stats.
    return undefined;
  }
}

export function peekProfileId(): string | undefined {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "null") as ProfileIdentity | null)?.id;
  } catch {
    return undefined;
  }
}
