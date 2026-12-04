// Demo build replacement for src/lib/transport.ts (aliased in vite.config.ts).
import type { AppClientSocket } from "../lib/transport";
import { createLocalSocket, localApi } from "./local-server";

export type { AppClientSocket };

export function createSocket(): AppClientSocket {
  return createLocalSocket() as unknown as AppClientSocket;
}

export async function getJson<T>(path: string): Promise<T | null> {
  return localApi<T>(path);
}
