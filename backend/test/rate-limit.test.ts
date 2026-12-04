import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { ConnectionCounter, KeyedRateLimiter, TokenBucket, clientIp } from "../src/socket/rate-limit.js";
import { RATE_LIMIT_MESSAGE, handle, type AppSocket } from "../src/socket/socket.types.js";

function clock(start = 0) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe("TokenBucket", () => {
  it("allows a burst, then refills over time", () => {
    const time = clock();
    const bucket = new TokenBucket(3, 1, time.now);
    expect([bucket.take(), bucket.take(), bucket.take(), bucket.take()]).toEqual([true, true, true, false]);
    time.advance(1000);
    expect(bucket.take()).toBe(true);
    expect(bucket.take()).toBe(false);
  });

  it("never refills past capacity", () => {
    const time = clock();
    const bucket = new TokenBucket(2, 10, time.now);
    time.advance(60_000);
    expect([bucket.take(), bucket.take(), bucket.take()]).toEqual([true, true, false]);
  });
});

describe("KeyedRateLimiter", () => {
  it("limits keys independently and forgets refilled ones", () => {
    const time = clock();
    const limiter = new KeyedRateLimiter(1, 1, time.now);
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("b")).toBe(true);
    time.advance(2000);
    limiter.sweep();
    expect(limiter.size).toBe(0);
  });
});

describe("ConnectionCounter", () => {
  it("caps concurrent connections and frees slots on release", () => {
    const counter = new ConnectionCounter(2);
    expect([counter.tryAcquire("ip"), counter.tryAcquire("ip"), counter.tryAcquire("ip")]).toEqual([true, true, false]);
    counter.release("ip");
    expect(counter.tryAcquire("ip")).toBe(true);
  });
});

describe("clientIp", () => {
  const socket = (forwarded?: string) => ({ handshake: { address: "10.0.0.1", headers: { "x-forwarded-for": forwarded } } }) as never;

  it("ignores X-Forwarded-For unless the proxy is trusted", () => {
    expect(clientIp(socket("1.2.3.4"), false)).toBe("10.0.0.1");
    expect(clientIp(socket("1.2.3.4, 5.6.7.8"), true)).toBe("1.2.3.4");
    expect(clientIp(socket(), true)).toBe("10.0.0.1");
  });
});

describe("handle()", () => {
  it("drops events over the per-socket limit and tells the client", () => {
    vi.useFakeTimers(); // freeze Date.now so no tokens refill mid-loop
    const socket = Object.assign(new EventEmitter(), { data: {} as Record<string, unknown> });
    const errors: string[] = [];
    const emit = socket.emit.bind(socket);
    socket.emit = ((event: string, ...args: unknown[]) => {
      if (event === "app:error") errors.push((args[0] as { message: string }).message);
      return emit(event, ...args);
    }) as typeof socket.emit;

    let calls = 0;
    handle(socket as unknown as AppSocket, "ping", () => (calls += 1));
    for (let i = 0; i < 50; i += 1) emit("ping");

    expect(calls).toBe(20);
    expect(errors.length).toBe(30);
    expect(errors.every((message) => message === RATE_LIMIT_MESSAGE)).toBe(true);
    vi.useRealTimers();
  });
});
