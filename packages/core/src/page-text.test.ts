import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@ashniva/db", () => ({ prisma: {} }));

const { extractPageText, pageTextForMatch, fetchPageTextUncached, fetchPageText, clearPageTextCache, pageFetchDeps } = await import("./page-text");

const html = (body: string, status = 200, headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" }) => new Response(body, { status, headers });
const PUBLIC = [{ address: "93.184.216.34", family: 4 }];

describe("extractPageText", () => {
  it("reads title, description, headings and visible text, and drops code", () => {
    const p = extractPageText(`<!doctype html><html><head><title>Gold &amp; Rings</title>
      <meta name="description" content="Handmade gold rings, free sizing">
      <style>.x{color:red}</style><script>var secret = "ignore me";</script></head>
      <body><!-- hidden note --><h1>Diwali <em>discount</em></h1><p>Shop   now</p><h2>Free shipping</h2>
      <noscript>enable js</noscript><script>alert(1)</script></body></html>`);
    expect(p.title).toBe("Gold & Rings");
    expect(p.description).toBe("Handmade gold rings, free sizing");
    expect(p.headings).toEqual(["Diwali discount", "Free shipping"]);
    expect(p.text).toContain("Shop now");
    expect(p.text).not.toMatch(/secret|alert|enable js|hidden note|color:red/);
  });

  it("copes with broken markup, unclosed scripts and entities", () => {
    const p = extractPageText("<title>Hi<h1>Big &#65; &#x42; &bogus; <p>text<script>var a = '<b>x</b>';");
    expect(p.text).not.toContain("var a");
    expect(p.text).toContain("Big A B &bogus; text");
    expect(extractPageText("").text).toBe("");
  });

  it("caps the text near 2000 characters and joins everything for matching", () => {
    const p = extractPageText(`<title>T</title><body>${"word ".repeat(2000)}</body>`);
    expect(p.text.length).toBe(2000);
    expect(pageTextForMatch(p).startsWith("T ")).toBe(true);
  });
});

describe("fetchPageTextUncached", () => {
  const fetchMock = vi.fn();
  const realGet = pageFetchDeps.get;
  beforeEach(() => {
    fetchMock.mockReset();
    pageFetchDeps.get = fetchMock as never;
    pageFetchDeps.lookup = vi.fn(async () => PUBLIC) as never;
    clearPageTextCache();
  });
  afterEach(() => {
    pageFetchDeps.get = realGet;
  });

  it("reads a page on the site's domain or a subdomain, sending no cookies", async () => {
    fetchMock.mockResolvedValue(html("<title>Hello</title><h1>Welcome</h1>"));
    expect((await fetchPageTextUncached("https://shop.acme.com/lp", "acme.com")).headings).toEqual(["Welcome"]);
    const [, target, init] = fetchMock.mock.calls[0]! as [URL, { address: string }, { headers: Record<string, string> }];
    // It connects to the address that was checked, not to a fresh DNS answer.
    expect(target.address).toBe(PUBLIC[0]!.address);
    expect(JSON.stringify(init.headers)).not.toMatch(/cookie/i);
    expect(JSON.stringify(init.headers)).toMatch(/AshnivaPageCheck/);
  });

  it.each([
    ["http://127.0.0.1/", "127.0.0.1"],
    ["http://169.254.169.254/latest/meta-data", "169.254.169.254"],
    ["http://[::1]/", "[::1]"],
    ["http://localhost/", "localhost"],
  ])("refuses %s without fetching", async (url, domain) => {
    await expect(fetchPageTextUncached(url, domain)).rejects.toThrow(/private/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses other domains, other schemes and hosts that resolve to private addresses", async () => {
    await expect(fetchPageTextUncached("https://evil.com/", "acme.com")).rejects.toThrow(/domain/);
    await expect(fetchPageTextUncached("https://notacme.com/", "acme.com")).rejects.toThrow(/domain/);
    await expect(fetchPageTextUncached("ftp://acme.com/", "acme.com")).rejects.toThrow(/http/);
    pageFetchDeps.lookup = vi.fn(async () => [{ address: "10.0.0.5", family: 4 }]) as never;
    await expect(fetchPageTextUncached("https://acme.com/", "acme.com")).rejects.toThrow(/private/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("re-checks every redirect: private IPs, other domains, and a rebinding host are refused", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }));
    await expect(fetchPageTextUncached("https://acme.com/a", "acme.com")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "https://evil.com/" } }));
    await expect(fetchPageTextUncached("https://acme.com/a", "acme.com")).rejects.toThrow(/domain/);

    fetchMock.mockReset().mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "https://internal.acme.com/" } }));
    pageFetchDeps.lookup = vi.fn(async (h: string) => (h === "internal.acme.com" ? [{ address: "192.168.1.9", family: 4 }] : PUBLIC)) as never;
    await expect(fetchPageTextUncached("https://acme.com/a", "acme.com")).rejects.toThrow(/private/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("follows at most 3 redirects", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "https://acme.com/next" } }));
    await expect(fetchPageTextUncached("https://acme.com/", "acme.com")).rejects.toThrow(/redirect/);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    fetchMock.mockReset().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/b" } })).mockResolvedValueOnce(html("<title>Done</title>"));
    expect((await fetchPageTextUncached("https://acme.com/", "acme.com")).title).toBe("Done");
  });

  it("refuses non-HTML, error pages and caps the body at 1 MB", async () => {
    fetchMock.mockResolvedValueOnce(html("{}", 200, { "content-type": "application/json" }));
    await expect(fetchPageTextUncached("https://acme.com/", "acme.com")).rejects.toThrow(/HTML/);
    fetchMock.mockResolvedValueOnce(html("nope", 404));
    await expect(fetchPageTextUncached("https://acme.com/", "acme.com")).rejects.toThrow(/404/);
    fetchMock.mockResolvedValueOnce(html("<title>Big</title>" + "x".repeat(3_000_000) + "<h1>Late</h1>"));
    const p = await fetchPageTextUncached("https://acme.com/", "acme.com");
    expect(p.title).toBe("Big");
    expect(p.headings).toEqual([]);
  });

  it("caches answers and gives null instead of throwing", async () => {
    fetchMock.mockResolvedValue(html("<title>Cached</title>"));
    expect((await fetchPageText("https://acme.com/c", "acme.com"))?.title).toBe("Cached");
    expect((await fetchPageText("https://acme.com/c", "acme.com"))?.title).toBe("Cached");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await fetchPageText("http://127.0.0.1/", "127.0.0.1")).toBeNull();
  });
});

describe("pinned connection", () => {
  it("really connects to the given address while keeping the page's own Host header", async () => {
    const http = await import("node:http");
    const server = http.createServer((req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(`<title>${req.headers.host}</title>`);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    try {
      // The name does not resolve anywhere: only the pinned address can make this work.
      const res = await pageFetchDeps.get(new URL(`http://pinned.invalid:${port}/`), { address: "127.0.0.1", family: 4 }, { headers: {}, signal: AbortSignal.timeout(3000) });
      expect(await res.text()).toBe(`<title>pinned.invalid:${port}</title>`);
    } finally {
      server.close();
    }
  });
});
