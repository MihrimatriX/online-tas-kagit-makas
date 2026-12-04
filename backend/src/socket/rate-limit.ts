import type { Socket } from "socket.io";

/**
 * Token bucket: `capacity` events in a burst, refilled at `refillPerSecond`.
 * The clock is injectable so tests don't need fake timers.
 */
export class TokenBucket {
  private tokens: number;
  private updatedAt: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly now: () => number = Date.now
  ) {
    this.tokens = capacity;
    this.updatedAt = now();
  }

  take(cost = 1) {
    const now = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.updatedAt) / 1000) * this.refillPerSecond);
    this.updatedAt = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }

  /** True once the bucket has refilled completely, so a keyed limiter can forget it. */
  isIdle() {
    return this.tokens + ((this.now() - this.updatedAt) / 1000) * this.refillPerSecond >= this.capacity;
  }
}

/** One bucket per key (an IP address, usually). Full buckets are dropped by `sweep`. */
export class KeyedRateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly now: () => number = Date.now
  ) {}

  take(key: string) {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = new TokenBucket(this.capacity, this.refillPerSecond, this.now);
      this.buckets.set(key, bucket);
    }
    return bucket.take();
  }

  sweep() {
    for (const [key, bucket] of this.buckets) if (bucket.isIdle()) this.buckets.delete(key);
  }

  get size() {
    return this.buckets.size;
  }
}

/** Caps concurrent sockets per key so one client can't hold thousands of connections. */
export class ConnectionCounter {
  private readonly counts = new Map<string, number>();

  constructor(private readonly max: number) {}

  tryAcquire(key: string) {
    const current = this.counts.get(key) ?? 0;
    if (current >= this.max) return false;
    this.counts.set(key, current + 1);
    return true;
  }

  release(key: string) {
    const next = (this.counts.get(key) ?? 1) - 1;
    if (next <= 0) this.counts.delete(key);
    else this.counts.set(key, next);
  }
}

/**
 * Client IP for limits. `x-forwarded-for` is only trusted when TRUST_PROXY=1,
 * otherwise any client could pick its own key and dodge the limits.
 */
export function clientIp(socket: Pick<Socket, "handshake">, trustProxy = process.env.TRUST_PROXY === "1") {
  if (trustProxy) {
    const forwarded = socket.handshake.headers["x-forwarded-for"];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return socket.handshake.address;
}

const envInt = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const limits = {
  /** Any socket event: burst of 20, then 10 per second. */
  eventBurst: envInt("RATE_EVENT_BURST", 20),
  eventPerSecond: envInt("RATE_EVENT_PER_SECOND", 10),
  /** Lobby creation per IP: burst of 5, then one a minute. */
  lobbyBurst: envInt("RATE_LOBBY_BURST", 5),
  lobbyPerMinute: envInt("RATE_LOBBY_PER_MINUTE", 1),
  maxConnectionsPerIp: envInt("MAX_CONNECTIONS_PER_IP", 20)
};

export const lobbyCreateLimiter = new KeyedRateLimiter(limits.lobbyBurst, limits.lobbyPerMinute / 60);
