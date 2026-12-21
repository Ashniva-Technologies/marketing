import { describe, expect, it } from "vitest";
import { fetchSheet, parseDataset, sheetCsvUrl, toDate } from "./datasets";

const id = "1AbcdefghijklmnopqrstuvwxYZ_0123456789";
const link = `https://docs.google.com/spreadsheets/d/${id}/edit#gid=42`;

describe("uploaded data", () => {
  it("maps a file onto a date, two text columns and three numbers", () => {
    const r = parseDataset("Day,City,Shop,Visits,Sales,Rate,Extra\n31/10/2026,Jaipur,A,10,₹1,200,5%,x", "2026-11-01");
    expect(r.columns).toMatchObject({ date: "Day", category: "City", subcategory: "Shop" });
    expect(r.rows[0]).toMatchObject({ date: "2026-10-31", category: "Jaipur", n1: 10 });
    expect(toDate("2026-02-30")).toBeNull();
    expect(() => parseDataset("only a header", "2026-11-01")).toThrow(/header row/);
  });

  it("builds the sheet address itself and refuses anything else", () => {
    expect(sheetCsvUrl(link)).toBe(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=42`);
    for (const bad of ["http://docs.google.com/spreadsheets/d/x", `https://docs.google.com.evil.test/spreadsheets/d/${id}`, "https://127.0.0.1/", `https://evil.test/?u=${link}`]) expect(() => sheetCsvUrl(bad)).toThrow();
  });

  it("follows Google's redirect to its file hosts and nowhere else", async () => {
    const seen: string[] = [];
    const via = (location: string) =>
      (async (url: string) => {
        seen.push(url);
        return url.startsWith("https://docs.google.com/") ? new Response(null, { status: 307, headers: { location } }) : new Response("a,b\n1,2", { headers: { "content-type": "text/csv" } });
      }) as unknown as typeof fetch;
    expect(await fetchSheet(link, via("https://doc-0.googleusercontent.com/f"))).toBe("a,b\n1,2");
    seen.length = 0;
    await expect(fetchSheet(link, via("http://169.254.169.254/x"))).rejects.toThrow(/Couldn't read/);
    expect(seen).toHaveLength(1);
  });
});
