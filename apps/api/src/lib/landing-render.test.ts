import { landingContentSchema, type LandingContent } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { LANDING_FORM_JS, esc, formScript, landingCsp, renderLandingPage, type RenderInput } from "./landing-render";

const EVIL = `</script><script>alert(1)</script><img src=x onerror=alert(2)>" onmouseover="alert(3)`;

function content(over: Partial<LandingContent> = {}): LandingContent {
  return landingContentSchema.parse({
    blocks: [
      { id: "hero01", type: "hero", data: { heading: EVIL, subheading: EVIL, ctaLabel: "<b>Go</b>", ctaHref: "#form", image: "https://cdn.example.com/h.png" } },
      { id: "text01", type: "text", data: { heading: EVIL, body: `${EVIL}\n\nSecond paragraph` } },
      { id: "faq001", type: "faq", data: { items: [{ q: EVIL, a: EVIL }] } },
      { id: "form", type: "form", data: { heading: EVIL, successMessage: EVIL, fields: [{ name: "phone", type: "phone", label: EVIL, required: true }, { name: "pick", type: "select", label: "Pick", options: ["<i>o</i>"] }] } },
      { id: "wa0001", type: "whatsapp", data: { number: "+91 98765 43210", message: EVIL } },
    ],
    seo: { title: "<b>Offer</b>", description: EVIL, noindex: true },
    ...over,
  });
}

const input = (over: Partial<RenderInput> = {}): RenderInput => ({
  pageId: "page1",
  title: "Offer",
  content: content(),
  canonicalUrl: "https://app.example.com/p/acme/offer",
  baseUrl: "https://app.example.com",
  nonce: "n0nce",
  ts: "1700000000000.abc",
  property: { publicKey: "pk_live_test123", consentMode: "off", partialCapture: "off" },
  ...over,
});

describe("rendering a landing page", () => {
  it("escapes everything a person typed", () => {
    const html = renderLandingPage(input());
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toMatch(/"\s*onmouseover=/);
    expect(html).toContain("&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    // Only our own scripts, each with the nonce.
    const scripts = html.match(/<script[^>]*>/g) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) expect(s).toContain('nonce="n0nce"');
    expect(html).toContain('href="https://wa.me/919876543210?text=');
    expect(html).toContain('<meta name="robots" content="noindex,nofollow">');
    expect(html).toContain('property="og:image" content="https://cdn.example.com/h.png"');
  });

  it("drops unsafe links and images even if they got past the schema", () => {
    const c = content();
    (c.blocks[0] as { data: { ctaHref: string; image: string } }).data.ctaHref = "javascript:alert(1)";
    (c.blocks[0] as { data: { ctaHref: string; image: string } }).data.image = "data:image/svg+xml,<svg onload=alert(1)>";
    const html = renderLandingPage(input({ content: c }));
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:image");
  });

  it("puts the tracker on with the site's key and consent settings", () => {
    const html = renderLandingPage(input({ property: { publicKey: "pk_live_abc", consentMode: "eea", partialCapture: "ours" }, content: content({ settings: { consentBanner: true, googleTagId: "G-TEST1234", gtmId: null } }) }));
    expect(html).toMatch(/<script async src="\/api\/a\.js\?k=pk_live_abc" data-key="pk_live_abc" data-require-consent data-banner data-consent-mode/);
    // Consent defaults come before the Google tag.
    const defaults = html.indexOf("gtag('consent','default'");
    const tag = html.indexOf("googletagmanager.com/gtag/js?id=G-TEST1234");
    expect(defaults).toBeGreaterThan(0);
    expect(tag).toBeGreaterThan(defaults);
    expect(html).toContain("data-ashniva-partial");
  });

  it("has no scripts at all in the editor preview", () => {
    const html = renderLandingPage(input({ preview: true }));
    expect(html).not.toContain("<script");
    expect(html).toContain('content="noindex,nofollow"');
  });

  it("serves a strict CSP and plain ES5 form code", () => {
    expect(landingCsp("abc")).toContain("script-src 'nonce-abc' 'strict-dynamic'");
    expect(landingCsp("abc")).toContain("object-src 'none'");
    expect(LANDING_FORM_JS).not.toMatch(/`|=>|\blet\b|\bconst\b/);
    expect(() => new Function(formScript())).not.toThrow();
    expect(esc(`<a href="x">'`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;");
  });
});
