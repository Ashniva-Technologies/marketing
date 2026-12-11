import { describe, expect, it } from "vitest";
import { bestMatch, parseSaleAmount, parseSaleDate, readOfflineSaleRow, suggestOfflineMapping, zoneOffsetMinutes } from "./offline-sales";

describe("parseSaleAmount", () => {
  it("reads amounts the way shops write them", () => {
    expect(parseSaleAmount("₹2,499.50")).toBe(2499.5);
    expect(parseSaleAmount("Rs. 1,00,000")).toBe(100000);
    expect(parseSaleAmount("2.499,50")).toBe(2499.5);
    expect(parseSaleAmount("1,234")).toBe(1234);
    expect(parseSaleAmount(99.999)).toBe(100);
    expect(parseSaleAmount("-50")).toBe(-50);
  });
  it("is null for anything that isn't an amount", () => {
    expect(parseSaleAmount("free")).toBeNull();
    expect(parseSaleAmount("")).toBeNull();
    expect(parseSaleAmount(null)).toBeNull();
    expect(parseSaleAmount(Number.NaN)).toBeNull();
  });
});

describe("parseSaleDate", () => {
  it("reads ISO, day-first, month names and times", () => {
    expect(parseSaleDate("2026-12-01")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(parseSaleDate("2026-12-01T10:00:00+05:30")?.toISOString()).toBe("2026-12-01T04:30:00.000Z");
    expect(parseSaleDate("01/12/2026")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(parseSaleDate("01/12/2026", "mdy")?.toISOString()).toBe("2026-01-12T00:00:00.000Z");
    expect(parseSaleDate("12/25/2026")?.toISOString()).toBe("2026-12-25T00:00:00.000Z");
    expect(parseSaleDate("1 Dec 2026 6:30 pm")?.toISOString()).toBe("2026-12-01T18:30:00.000Z");
    expect(parseSaleDate("Dec 1, 2026")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(parseSaleDate("01-12-26 18:05")?.toISOString()).toBe("2026-12-01T18:05:00.000Z");
  });
  it("reads wall-clock times in the workspace zone", () => {
    expect(parseSaleDate("2026-12-01 10:00", "auto", 330)?.toISOString()).toBe("2026-12-01T04:30:00.000Z");
    // Excel serial 46357 = 2026-12-01
    expect(parseSaleDate(46357, "auto", 330)?.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(parseSaleDate(new Date(Date.UTC(2026, 11, 1, 10)), "auto", 330)?.toISOString()).toBe("2026-12-01T04:30:00.000Z");
  });
  it("refuses impossible dates", () => {
    expect(parseSaleDate("31/02/2026")).toBeNull();
    expect(parseSaleDate("2026-13-01")).toBeNull();
    expect(parseSaleDate("yesterday")).toBeNull();
    expect(parseSaleDate(12)).toBeNull();
  });
});

describe("zoneOffsetMinutes", () => {
  it("knows India and UTC", () => {
    expect(zoneOffsetMinutes("Asia/Kolkata")).toBe(330);
    expect(zoneOffsetMinutes("UTC")).toBe(0);
    expect(zoneOffsetMinutes("Not/AZone")).toBe(0);
  });
});

describe("suggestOfflineMapping", () => {
  it("guesses common POS headers, each column once", () => {
    expect(suggestOfflineMapping(["Bill No", "Bill Date", "Net Amount", "Mobile", "E-mail", "Store Name", "Promo Code"])).toEqual({
      orderId: "Bill No",
      orderedAt: "Bill Date",
      amount: "Net Amount",
      phone: "Mobile",
      email: "E-mail",
      location: "Store Name",
      couponCode: "Promo Code",
    });
  });
});

describe("readOfflineSaleRow", () => {
  const mapping = { orderId: "id", orderedAt: "date", amount: "amt", email: "em", phone: "ph", couponCode: "cc" };
  const now = new Date("2026-12-10T00:00:00Z");
  it("reads a good row and normalises the coupon", () => {
    const r = readOfflineSaleRow({ id: " B-1 ", date: "2026-12-01", amt: "1,500", em: "a@b.co", ph: "98765 43210", cc: "diwali" }, mapping, { currency: "INR", now });
    expect(r).toEqual({ sale: expect.objectContaining({ orderId: "B-1", amount: 1500, currency: "INR", email: "a@b.co", phone: "98765 43210", couponCode: "DIWALI" }) });
  });
  it("drops a malformed email or phone instead of failing the row", () => {
    const r = readOfflineSaleRow({ id: "1", date: "2026-12-01", amt: "5", em: "nope", ph: "12" }, mapping, { currency: "INR", now });
    expect("sale" in r && r.sale.email).toBe(null);
    expect("sale" in r && r.sale.phone).toBe(null);
  });
  it("says what's wrong", () => {
    expect(readOfflineSaleRow({ date: "2026-12-01", amt: "5" }, mapping, { currency: "INR", now })).toEqual({ error: "No order number." });
    expect(readOfflineSaleRow({ id: "1", date: "soon", amt: "5" }, mapping, { currency: "INR", now })).toEqual({ error: '"soon" is not a date.' });
    expect(readOfflineSaleRow({ id: "1", date: "2027-01-05", amt: "5" }, mapping, { currency: "INR", now })).toEqual({ error: "The sale date is in the future." });
    expect(readOfflineSaleRow({ id: "1", date: "2026-12-01", amt: "-5" }, mapping, { currency: "INR", now })).toEqual({ error: "The amount is negative (returns are not imported)." });
    expect(readOfflineSaleRow({ id: "1", date: "2026-12-01", amt: "5" }, { ...mapping, currency: "c" }, { currency: "INR", now })).toEqual({ sale: expect.objectContaining({ currency: "INR" }) });
  });
});

describe("bestMatch", () => {
  it("keeps the strongest signal", () => {
    expect(bestMatch(["coupon", "visitor", "phone"])).toEqual({ matchedBy: "phone", confidence: 85 });
    expect(bestMatch(["gclid", "order_id"])).toEqual({ matchedBy: "order_id", confidence: 100 });
    expect(bestMatch([])).toEqual({ matchedBy: null, confidence: 0 });
  });
});
