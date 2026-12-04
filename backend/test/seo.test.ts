import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { injectSeo, resolvePublicOrigin, seoForRequest } from "../src/seo.js";

const indexHtml = readFileSync(fileURLToPath(new URL("../../frontend/index.html", import.meta.url)), "utf8");

describe("seo", () => {
  it("resolves the public origin from config or proxy headers", () => {
    expect(resolvePublicOrigin({ publicOrigin: "https://rps.example/" })).toBe("https://rps.example");
    expect(
      resolvePublicOrigin({ forwardedProto: "https, http", forwardedHost: "play.example.com", host: "localhost:4000" })
    ).toBe("https://play.example.com");
  });

  it("keeps overlays out of search engines", () => {
    const overlay = seoForRequest({ path: "/overlay/ZZ", code: "ZZ", overlay: true, origin: "https://play.example" });
    expect(overlay.robots).toBe("noindex, nofollow");
  });

  it("escapes hostile lobby names", () => {
    const hostile = seoForRequest({
      path: "/",
      code: "abc12",
      origin: "https://play.example",
      lobby: { name: '</script><script>alert(1)</script> $1 $&', code: "ABC12", playerCount: 4 }
    });
    const injected = injectSeo(indexHtml, hostile);
    expect(injected).not.toContain("<script>alert(1)");
    expect(injected).toMatch(/\$1 \$&/);
    expect(injected).toMatch(/href="https:\/\/play.example\/\?code=ABC12"/);
    expect(injected).toMatch(/content="https:\/\/play.example\/og.png"/);
  });
});
