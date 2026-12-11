/** Reading offline sale files and Google Sheet links (no database). */
import ExcelJS from "exceljs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGoogleSheet, googleSheetCsvUrl, OfflineSalesError, parseSalesCsv, parseSalesFile, saleHashes } from "./offline-sales";
import { sha256 } from "./crypto";

afterEach(() => vi.unstubAllGlobals());

describe("parseSalesFile", () => {
  it("reads CSV with a BOM, quoted commas and blank lines", async () => {
    const t = await parseSalesFile(Buffer.from('﻿Bill No,Amount,Note\n"B-1","1,500","a, b"\n\nB-2,99,\n'));
    expect(t.headers).toEqual(["Bill No", "Amount", "Note"]);
    expect(t.rows).toEqual([{ "Bill No": "B-1", Amount: "1,500", Note: "a, b" }, { "Bill No": "B-2", Amount: "99", Note: "" }]);
  });
  it("reads the first sheet of an XLSX, with real dates, formulas and empty rows skipped", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sales");
    ws.addRow(["Order", "Date", "Total"]);
    ws.addRow(["X1", new Date(Date.UTC(2026, 11, 1, 10, 0)), 250]);
    ws.addRow([]);
    ws.addRow(["X2", "02/12/2026", { formula: "100+50", result: 150 }]);
    const t = await parseSalesFile(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(t.headers).toEqual(["Order", "Date", "Total"]);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]!.Date).toBeInstanceOf(Date);
    expect(t.rows[1]).toEqual({ Order: "X2", Date: "02/12/2026", Total: 150 });
  });
  it("refuses binary junk and headerless files", async () => {
    await expect(parseSalesFile(Buffer.from([0, 1, 2, 3, 0, 0, 9, 9, 9]))).rejects.toBeInstanceOf(OfflineSalesError);
    expect(() => parseSalesCsv("")).toThrow(OfflineSalesError);
  });
});

describe("Google Sheets", () => {
  it("turns sheet links into CSV export links, and refuses other hosts", () => {
    expect(googleSheetCsvUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit#gid=42")).toBe("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/export?format=csv&gid=42");
    expect(googleSheetCsvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pub?gid=0&single=true&output=csv")).toBe("https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pub?output=csv&gid=0");
    expect(googleSheetCsvUrl("https://evil.com/spreadsheets/d/1AbCdEfGhIjKlMn")).toBeNull();
    expect(googleSheetCsvUrl("http://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn")).toBeNull();
    expect(googleSheetCsvUrl("https://x@docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn")).toBeNull();
  });
  it("follows Google's own redirect only", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 307, headers: { location: "https://doc-0s.googleusercontent.com/export/x" } }))
      .mockResolvedValueOnce(new Response("Order,Amount\nA,1\n", { status: 200, headers: { "content-type": "text/csv" } }));
    vi.stubGlobal("fetch", fetch);
    const t = await fetchGoogleSheet("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit");
    expect(t.rows).toEqual([{ Order: "A", Amount: "1" }]);
    expect(fetch.mock.calls[1]![0]).toBe("https://doc-0s.googleusercontent.com/export/x");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://evil.com/x" } })));
    await expect(fetchGoogleSheet("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit")).rejects.toThrow("somewhere unexpected");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>sign in</html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(fetchGoogleSheet("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit")).rejects.toThrow("isn't shared");
  });
});

describe("saleHashes", () => {
  it("hashes for matching, Meta and Google, never keeping the raw values", () => {
    const h = saleHashes("Riya.Sharma@Gmail.com ", "098765 43210", "Asia/Kolkata");
    expect(h.emailHash).toBe(sha256("riya.sharma@gmail.com"));
    expect(h.googleEmailHash).toBe(sha256("riyasharma@gmail.com"));
    expect(h.phoneHash).toBe(sha256("9876543210"));
    expect(h.metaPhoneHash).toBe(sha256("919876543210"));
    expect(h.googlePhoneHash).toBe(sha256("+919876543210"));
    expect(JSON.stringify(h)).not.toContain("9876543210\"");
  });
});
