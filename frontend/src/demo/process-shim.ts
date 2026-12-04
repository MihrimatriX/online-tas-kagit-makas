// The backend reads `process.env` (config, persistence). In the page there is no `process`, so the
// demo provides one before any engine module loads: no file persistence, and lobby limits relaxed
// for a single local player. Imported first by local-server.ts.
const scope = globalThis as unknown as { process?: { env: Record<string, string>; cwd: () => string } };
scope.process ??= { env: {}, cwd: () => "/" };
Object.assign(scope.process.env, { PERSIST: "0", RATE_LOBBY_BURST: "50", RATE_LOBBY_PER_MINUTE: "60" });

// socket.types.ts batches broadcasts with setImmediate, which browsers don't have.
const timers = globalThis as unknown as { setImmediate?: (fn: () => void) => unknown };
timers.setImmediate ??= (fn: () => void) => setTimeout(fn, 0);

export {};
