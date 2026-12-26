import cors from "cors";
import express from "express";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { config, configWarnings } from "./config.js";
import { injectSeo, resolvePublicOrigin, seoForRequest } from "./seo.js";
import { registerAdminEvents } from "./socket/admin.events.js";
import { registerPlayerEvents } from "./socket/player.events.js";
import { SocketContext } from "./socket/socket.types.js";
import { clientIp, ConnectionCounter, lobbyCreateLimiter, limits } from "./socket/rate-limit.js";
import { MemoryStore } from "./state/memory-store.js";
import { loadPersistedStore, quarantineDataFile, savePersistedStore } from "./state/persist.js";
import { LEADERBOARD_MIN_MATCHES, leaderboard, toPublicProfile } from "./tournament/stats.service.js";
import { restoreAfterBoot, sweepIdleLobbies } from "./tournament/presence.service.js";

const { port, host } = config;
for (const warning of configWarnings(config)) console.warn(`[config] ${warning}`);
const corsOrigin = resolveCorsOrigin();
const __dirname = dirname(fileURLToPath(import.meta.url));
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

const app = express();
app.disable("x-powered-by");
if (config.trustProxy) app.set("trust proxy", 1);
app.use(cors({ origin: corsOrigin }));
app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin"
  });
  next();
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: corsOrigin, methods: ["GET", "POST"] },
  maxHttpBufferSize: 16 * 1024
});

const store = loadStore();

const context: SocketContext = { io, store };

app.get("/api/leaderboard", (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
  res.set("Cache-Control", "no-store").json({ players: leaderboard(store, limit), minMatches: LEADERBOARD_MIN_MATCHES });
});

app.get("/api/profiles/:id", (req, res) => {
  const profile = store.profiles.get(req.params.id);
  if (!profile) return void res.status(404).json({ error: "Profil bulunamadı" });
  res.set("Cache-Control", "no-store").json(toPublicProfile(profile));
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, version: config.version, uptime: Math.round(process.uptime()), lobbies: store.lobbies.size });
});

const frontendDist = config.frontendDist ?? join(__dirname, "../../frontend/dist");
if (config.serveFrontend && existsSync(frontendDist)) {
  const indexPath = join(frontendDist, "index.html");
  const indexHtml = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : "";
  app.use(express.static(frontendDist, { index: false, maxAge: "1h" }));
  app.get(/.*/, (req, res) => {
    const origin = resolvePublicOrigin({
      publicOrigin: config.publicOrigin,
      forwardedProto: req.get("x-forwarded-proto"),
      forwardedHost: req.get("x-forwarded-host"),
      protocol: req.protocol,
      host: req.get("host")
    });
    const overlayMatch = req.path.match(/^\/overlay\/([^/]+)$/i);
    const code = String(overlayMatch?.[1] ?? req.query.code ?? "")
      .trim()
      .toUpperCase()
      .slice(0, 8);
    const lobby = code ? store.findLobbyByCode(code) : null;
    const tags = seoForRequest({
      path: req.path,
      code,
      overlay: Boolean(overlayMatch),
      origin,
      lobby: lobby ? { name: lobby.name, code: lobby.code, playerCount: lobby.players.length } : null
    });
    if (overlayMatch) res.set("X-Robots-Tag", "noindex, nofollow");
    res.set("Cache-Control", "no-cache");
    res.type("html").send(injectSeo(indexHtml, tags));
  });
}

const connections = new ConnectionCounter(limits.maxConnectionsPerIp);
io.use((socket, next) => {
  const ip = clientIp(socket);
  if (!connections.tryAcquire(ip)) return next(new Error("Bu adresten çok fazla bağlantı var"));
  socket.once("disconnect", () => connections.release(ip));
  next();
});

io.on("connection", (socket) => {
  registerPlayerEvents(socket, context);
  registerAdminEvents(socket, context);
});

httpServer.listen(port, host, () => {
  restoreAfterBoot(context);
  setInterval(() => sweepIdleLobbies(context), SWEEP_INTERVAL_MS).unref();
  setInterval(() => lobbyCreateLimiter.sweep(), 60_000).unref();
  console.log(`RPS Arena ${config.version} (${config.env}) listening on http://${host}:${port}`);
});

// Docker stop / Ctrl+C: flush the debounced write so a restart loses nothing.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    try {
      savePersistedStore(store);
    } catch (error) {
      console.error("Final persist failed", error);
    }
    process.exit(0);
  });
}

function loadStore() {
  const loaded = new MemoryStore();
  try {
    if (loadPersistedStore(loaded)) console.log(`Loaded persisted state: ${loaded.lobbies.size} lobbies`);
    return loaded;
  } catch (error) {
    console.error(`Failed to load persisted state, starting empty. Old file kept at: ${quarantineDataFile() ?? "(could not move)"}`, error);
    return new MemoryStore(); // not `loaded`: it may be half filled
  }
}

function resolveCorsOrigin(): boolean | string | string[] {
  const raw = config.frontendOrigin;
  if (!raw || raw === "*" || raw === "true") {
    // Same-origin container / LAN access reflects the request Origin; plain dev defaults to Vite.
    if (!raw && !config.serveFrontend) return "http://localhost:5173";
    return true;
  }
  if (raw.includes(",")) {
    return raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }
  return raw;
}
