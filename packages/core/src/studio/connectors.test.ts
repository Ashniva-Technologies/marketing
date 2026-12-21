import { describe, expect, it } from "vitest";
import { readConnector, readPostgres, readYoutube, tableFromBody } from "./connectors";

describe("connectors", () => {
  it("reads a list of records from JSON or CSV", () => {
    expect(tableFromBody('{"data":[{"day":"2026-10-01","n":5},{"day":"2026-10-02","extra":{"a":1}}]}')).toEqual({ header: ["day", "n", "extra"], rows: [["2026-10-01", "5", ""], ["2026-10-02", "", ""]] });
    expect(tableFromBody("day,n\n2026-10-01,5\n")).toEqual({ header: ["day", "n"], rows: [["2026-10-01", "5"]] });
    expect(() => tableFromBody("42")).toThrow(/JSON list/);
  });

  it("refuses addresses inside the network", async () => {
    await expect(readPostgres("postgres://u:p@127.0.0.1:5432/db", "select 1")).rejects.toThrow(/private/);
    await expect(readConnector("org", { type: "mysql", url: "mysql://u:p@10.0.0.5/db", query: "select 1" })).rejects.toThrow(/private/);
    await expect(readConnector("org", { type: "url", url: "https://169.254.169.254/latest" })).rejects.toThrow(/private/);
    await expect(readConnector("org", { type: "url", url: "http://example.com/a.csv" })).rejects.toThrow(/https/);
  });

  it("builds a table of a YouTube channel's uploads, sending the key in a header", async () => {
    const calls: string[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push(url);
      expect((init.headers as Record<string, string>)["X-goog-api-key"]).toBe("k".repeat(30));
      const items = url.includes("/channels") ? [{ contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] : url.includes("/playlistItems") ? [{ contentDetails: { videoId: "v1" } }] : [{ snippet: { title: "Hello", channelTitle: "Acme", publishedAt: "2026-10-01T09:00:00Z" }, statistics: { viewCount: "12" } }];
      return new Response(JSON.stringify({ items }));
    }) as unknown as typeof fetch;
    const table = await readYoutube("k".repeat(30), "@acme", fake);
    expect(table.rows).toEqual([["2026-10-01T09:00:00Z", "Hello", "Acme", "12", "0", "0"]]);
    expect(calls.join(" ")).not.toContain("kkk");
  });
});
