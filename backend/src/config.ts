import { z } from "zod";

const flag = z.enum(["0", "1"]).optional();
const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().min(1).default("0.0.0.0"),
  SERVE_FRONTEND: flag,
  FRONTEND_DIST: z.string().min(1).optional(),
  FRONTEND_ORIGIN: z.string().trim().optional(),
  PUBLIC_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  TRUST_PROXY: flag,
  GIT_SHA: z.string().trim().optional(),
  RATE_EVENT_BURST: positiveInt(20),
  RATE_EVENT_PER_SECOND: positiveInt(10),
  RATE_LOBBY_BURST: positiveInt(5),
  RATE_LOBBY_PER_MINUTE: positiveInt(1),
  MAX_CONNECTIONS_PER_IP: positiveInt(20)
});

export type AppConfig = ReturnType<typeof loadConfig>;

/** Empty strings (e.g. `PUBLIC_ORIGIN=` in compose) mean "unset", not an invalid value. */
function withoutBlanks(env: NodeJS.ProcessEnv) {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ""));
}

/**
 * Parses and validates the environment once at boot. A typo such as `PORT=40OO`
 * stops the server with a readable message instead of failing later at runtime.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(withoutBlanks(env));
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const e = parsed.data;
  return {
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === "production",
    port: e.PORT,
    host: e.HOST,
    serveFrontend: e.SERVE_FRONTEND === "1",
    frontendDist: e.FRONTEND_DIST,
    frontendOrigin: e.FRONTEND_ORIGIN,
    publicOrigin: e.PUBLIC_ORIGIN?.replace(/\/+$/, ""),
    trustProxy: e.TRUST_PROXY === "1",
    version: e.GIT_SHA || "dev",
    limits: {
      eventBurst: e.RATE_EVENT_BURST,
      eventPerSecond: e.RATE_EVENT_PER_SECOND,
      lobbyBurst: e.RATE_LOBBY_BURST,
      lobbyPerMinute: e.RATE_LOBBY_PER_MINUTE,
      maxConnectionsPerIp: e.MAX_CONNECTIONS_PER_IP
    }
  };
}

/** Production setups that work but are probably not what the operator wants. */
export function configWarnings(config: AppConfig) {
  if (!config.isProduction) return [];
  const warnings: string[] = [];
  if (!config.publicOrigin) warnings.push("PUBLIC_ORIGIN is unset: canonical/OG links will follow request headers.");
  if (!config.trustProxy) warnings.push("TRUST_PROXY is off: behind a reverse proxy every client shares one rate-limit key.");
  if (!config.frontendOrigin || config.frontendOrigin === "*")
    warnings.push("FRONTEND_ORIGIN reflects any origin; set it to your domain if the frontend is served elsewhere.");
  return warnings;
}

function loadOrExit() {
  try {
    return loadConfig();
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}

export const config = loadOrExit();
