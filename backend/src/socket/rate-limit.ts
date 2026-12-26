import type { Socket } from "socket.io";
import { config } from "../config.js";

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
 * Client IP for limits. `x-forwarded-for` is only trusted when TRUST_PROXY=1, and then only
 * its last entry: that one was written by our proxy. Anything before it came from the client,
 * who could otherwise pick a new key per request and dodge the limits.
 */
export function clientIp(socket: Pick<Socket, "handshake">, trustProxy = config.trustProxy) {
  if (trustProxy) {
    const forwarded = socket.handshake.headers["x-forwarded-for"];
    const last = String(forwarded ?? "").split(",").at(-1)?.trim();
    if (last) return last;
  }
  return socket.handshake.address;
}

export const limits = config.limits;

export const lobbyCreateLimiter = new KeyedRateLimiter(limits.lobbyBurst, limits.lobbyPerMinute / 60);
