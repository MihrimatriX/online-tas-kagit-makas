import { describe, expect, it } from "vitest";
import { configWarnings, loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("applies defaults for an empty environment", () => {
    const config = loadConfig({});
    expect(config).toMatchObject({ port: 4000, host: "0.0.0.0", serveFrontend: false, trustProxy: false, version: "dev" });
    expect(config.limits).toEqual({ eventBurst: 20, eventPerSecond: 10, lobbyBurst: 5, lobbyPerMinute: 1, maxConnectionsPerIp: 20 });
  });

  it("treats blank values as unset", () => {
    expect(loadConfig({ PUBLIC_ORIGIN: "", PORT: " " }).port).toBe(4000);
  });

  it("parses flags, numbers and strips the trailing slash of PUBLIC_ORIGIN", () => {
    const config = loadConfig({ PORT: "8080", TRUST_PROXY: "1", SERVE_FRONTEND: "1", PUBLIC_ORIGIN: "https://rps.example/", MAX_CONNECTIONS_PER_IP: "5" });
    expect(config).toMatchObject({ port: 8080, trustProxy: true, serveFrontend: true, publicOrigin: "https://rps.example" });
    expect(config.limits.maxConnectionsPerIp).toBe(5);
  });

  it("fails fast with every invalid variable named", () => {
    expect(() => loadConfig({ PORT: "40OO", TRUST_PROXY: "yes", PUBLIC_ORIGIN: "ftp://x" })).toThrow(
      /PORT[\s\S]*PUBLIC_ORIGIN[\s\S]*TRUST_PROXY/
    );
  });
});

describe("configWarnings", () => {
  it("stays quiet outside production", () => {
    expect(configWarnings(loadConfig({}))).toEqual([]);
  });

  it("flags risky production defaults and clears once configured", () => {
    expect(configWarnings(loadConfig({ NODE_ENV: "production" }))).toHaveLength(3);
    const tuned = loadConfig({ NODE_ENV: "production", PUBLIC_ORIGIN: "https://rps.example", TRUST_PROXY: "1", FRONTEND_ORIGIN: "https://rps.example" });
    expect(configWarnings(tuned)).toEqual([]);
  });
});
