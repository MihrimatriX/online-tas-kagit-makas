// How the app talks to the game server. The demo build (vite --mode demo) swaps this module for
// src/demo/transport.ts, which runs the engine in the page; nothing below ends up in that build.
import { io } from "socket.io-client";

// Same-origin prod (SERVE_FRONTEND=1) → empty VITE_SOCKET_URL uses window origin
const serverUrl =
  import.meta.env.VITE_SOCKET_URL || (import.meta.env.PROD ? window.location.origin : "http://localhost:4000");

export function createSocket() {
  return io(serverUrl, {
    autoConnect: true,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000
  });
}

export type AppClientSocket = ReturnType<typeof createSocket>;

/** GET a JSON endpoint; `null` for 404. */
export async function getJson<T>(path: string): Promise<T | null> {
  const response = await fetch(`${serverUrl}${path}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}
