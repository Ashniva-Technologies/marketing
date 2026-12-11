import { spreadsheetIdFrom } from "@ashniva/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, bqFields, bqRow, bqWindowDays, localDay, mergeSql, sheetTab } from "./data-exports";
import { GoogleExportError, googleExportAuthorizeUrl, purposesOf, runBqQuery, writeSpreadsheet } from "./google-export";

afterEach(() => vi.restoreAllMocks());

describe("sheetTab", () => {
  const lead = {
    created_date: "2026-12-09",
    created_at: new Date("2026-12-09T04:30:00Z"),
    workspace_id: "ws1",
    lead_id: "l1",
    platform: "META",
    status: "WON",
    value: 1500,
    currency: "INR",
    name: "Riya",
    email: "riya@example.com",
    phone: "+919876543210",
  };

  it("leaves contact columns out unless they are allowed", () => {
    const off = sheetTab("leads", [lead], { timezone: "Asia/Kolkata", includeContacts: false });
    expect(off.values[0]).not.toContain("Email");
    expect(JSON.stringify(off.values)).not.toContain("riya@example.com");
    const on = sheetTab("leads", [lead], { timezone: "Asia/Kolkata", includeContacts: true });
    expect(on.values[0]).toEqual(expect.arrayContaining(["Name", "Email", "Phone"]));
    expect(JSON.stringify(on.values)).toContain("riya@example.com");
  });

  it("writes dates as spreadsheet serials in workspace time and formats money in the one currency", () => {
    const tab = sheetTab("leads", [lead], { timezone: "Asia/Kolkata", includeContacts: false });
    const h = tab.values[0] as string[];
    const row = tab.values[1]!;
    // 2026-12-09 is 46365 days after 1899-12-30; 04:30Z is 10:00 in Kolkata.
    expect(row[h.indexOf("Date")]).toBe(46365);
    expect(row[h.indexOf("Received")]).toBeCloseTo(46365 + 10 / 24, 6);
    expect(tab.formats[h.indexOf("Value")]).toBe('"₹"#,##0.00');
    expect(tab.formats[h.indexOf("Date")]).toBe("yyyy-mm-dd");
    expect(tab.title).toBe("Leads");
  });

  it("uses a plain number format when rows mix currencies", () => {
    const rows = [{ date: "2026-12-09", spend: 10, currency: "INR" }, { date: "2026-12-09", spend: 5, currency: "USD" }];
    const tab = sheetTab("campaign_daily", rows, { timezone: "UTC", includeContacts: false });
    expect(tab.formats[(tab.values[0] as string[]).indexOf("Spend")]).toBe("#,##0.00");
  });
});

describe("BigQuery", () => {
  it("has a fixed schema with required keys", () => {
    const fields = bqFields("site_daily");
    expect(fields.find((f) => f.name === "date")).toEqual({ name: "date", type: "DATE", mode: "REQUIRED" });
    expect(fields.find((f) => f.name === "workspace_id")?.mode).toBe("REQUIRED");
    expect(fields.find((f) => f.name === "visitors")).toEqual({ name: "visitors", type: "INT64", mode: "NULLABLE" });
    expect(bqFields("leads").find((f) => f.name === "value")?.type).toBe("NUMERIC");
  });

  it("turns timestamps into ISO strings and fills every column", () => {
    const row = bqRow("leads", { lead_id: "l1", created_at: new Date("2026-12-09T04:30:00Z") });
    expect(row.created_at).toBe("2026-12-09T04:30:00.000Z");
    expect(row).toHaveProperty("email", null);
  });

  it("MERGEs on the keys, updates the rest, and deletes gone rows only inside the window", () => {
    const sql = mergeSql("campaign_daily", { projectId: "p-1", datasetId: "d" }, "_stage", false);
    expect(sql).toContain("MERGE `p-1.d.campaign_daily` T\nUSING `p-1.d._stage` S");
    expect(sql).toContain("ON T.workspace_id = S.workspace_id AND T.date = S.date AND T.campaign_id = S.campaign_id");
    expect(sql).toContain("WHEN MATCHED THEN UPDATE SET platform = S.platform");
    expect(sql).not.toContain("SET date =");
    expect(sql).toContain("WHEN NOT MATCHED BY TARGET THEN INSERT ROW");
    expect(sql).toContain("WHEN NOT MATCHED BY SOURCE AND T.workspace_id = @workspace_id AND T.date >= @since THEN DELETE");
    expect(sql).not.toContain("email");
    expect(mergeSql("leads", { projectId: "p-1", datasetId: "d" }, "_s", true)).not.toContain("= NULL");
  });

  it("widens the BigQuery window back to the last good run, at most 90 days", () => {
    const at = (iso: string) => new Date(iso);
    expect(bqWindowDays(null, "2026-12-10", "UTC")).toBe(90);
    expect(bqWindowDays(at("2026-12-10T01:00:00Z"), "2026-12-10", "UTC")).toBe(3);
    expect(bqWindowDays(at("2026-12-09T01:00:00Z"), "2026-12-10", "UTC")).toBe(3);
    expect(bqWindowDays(at("2026-11-30T01:00:00Z"), "2026-12-10", "UTC")).toBe(12);
    expect(bqWindowDays(at("2025-12-10T01:00:00Z"), "2026-12-10", "UTC")).toBe(90);
    // The last run's day is read in the workspace's timezone.
    expect(bqWindowDays(at("2026-12-06T20:00:00Z"), "2026-12-10", "Asia/Kolkata")).toBe(5);
  });

  it("also replaces older days a run rebuilt in full, and ignores anything that isn't a date", () => {
    const sql = mergeSql("lead_roi", { projectId: "p-1", datasetId: "d" }, "_s", false, ["2026-10-01", "2026-10-02", "x'); DROP TABLE t; --"]);
    expect(sql).toContain("WHEN NOT MATCHED BY SOURCE AND T.workspace_id = @workspace_id AND (T.date >= @since OR T.date IN (DATE '2026-10-01', DATE '2026-10-02')) THEN DELETE");
    expect(sql).not.toContain("DROP");
  });

  it("waits for a query job and reports its error", async () => {
    let polls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/jobs")) return new Response(JSON.stringify({ jobReference: { jobId: "j1", location: "EU" }, status: { state: "RUNNING" } }));
      polls++;
      expect(url).toContain("/jobs/j1?location=EU");
      return new Response(JSON.stringify({ jobReference: { jobId: "j1" }, status: { state: "DONE", errorResult: { reason: "accessDenied", message: "Access Denied: Table" } } }));
    });
    const err = await runBqQuery("t", { projectId: "p-1", datasetId: "d" }, "SELECT 1", [], { jobId: "j1", pollMs: 0 }).catch((e: unknown) => e);
    expect(polls).toBe(1);
    expect(err).toBeInstanceOf(GoogleExportError);
    expect((err as GoogleExportError).kind).toBe("PERMISSION");
    expect((err as GoogleExportError).stopsExport).toBe(true);
  });
});

describe("Google export sign-in", () => {
  it("asks only for what the purposes need", () => {
    process.env.GOOGLE_EXPORT_CLIENT_ID = "cid";
    const url = new URL(googleExportAuthorizeUrl({ redirectUri: "https://app.example/cb", state: "s", purposes: ["BIGQUERY"] }));
    expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/bigquery");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.has("include_granted_scopes")).toBe(false);
    delete process.env.GOOGLE_EXPORT_CLIENT_ID;
  });

  it("reads which purposes a token covers", () => {
    expect(purposesOf(["https://www.googleapis.com/auth/spreadsheets"])).toEqual([]);
    expect(purposesOf(["https://www.googleapis.com/auth/spreadsheets", "https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/bigquery"])).toEqual(["SHEETS", "BIGQUERY"]);
  });

  it("classifies Google errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } }), { status: 404 }));
    const err = (await writeSpreadsheet("t", "missing", []).catch((e: unknown) => e)) as GoogleExportError;
    expect(err.kind).toBe("NOT_FOUND");
    expect(err.message).toContain("Requested entity was not found.");
    expect(err.retryable).toBe(false);
  });
});

describe("helpers", () => {
  it("finds the spreadsheet id in a link", () => {
    expect(spreadsheetIdFrom("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0")).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789");
    expect(spreadsheetIdFrom(" 1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 ")).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789");
    expect(spreadsheetIdFrom("https://example.com/sheet")).toBeNull();
  });

  it("works out local days", () => {
    expect(localDay(new Date("2026-12-09T19:00:00Z"), "Asia/Kolkata")).toBe("2026-12-10");
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
  });
});
