import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyHubspotSignature } from "./hubspot";
import { isSalesforceInstance, soqlString } from "./salesforce";
import { isZohoAccountsServer, isZohoApiDomain } from "./zoho";

describe("verifyHubspotSignature (v3)", () => {
  const secret = "app-secret";
  const now = 1_765_000_000_000;
  const uri = "https://app.example.com/api/inbound/crm/hubspot";
  const rawBody = '[{"objectId":1}]';
  const sign = (u: string, ts: number) => createHmac("sha256", secret).update(`POST${u}${rawBody}${ts}`).digest("base64");

  it("accepts a fresh, correctly signed request", () => {
    expect(verifyHubspotSignature({ method: "post", uri, rawBody, timestamp: String(now), signature: sign(uri, now) }, secret, now)).toBe(true);
  });
  it("rejects a wrong body, secret or a stale timestamp", () => {
    const signature = sign(uri, now);
    expect(verifyHubspotSignature({ method: "POST", uri, rawBody: "[]", timestamp: String(now), signature }, secret, now)).toBe(false);
    expect(verifyHubspotSignature({ method: "POST", uri, rawBody, timestamp: String(now), signature }, "other", now)).toBe(false);
    expect(verifyHubspotSignature({ method: "POST", uri, rawBody, timestamp: String(now), signature }, secret, now + 6 * 60_000)).toBe(false);
    expect(verifyHubspotSignature({ method: "POST", uri, rawBody, timestamp: undefined, signature }, secret, now)).toBe(false);
  });
  it("decodes the URL characters HubSpot decodes before signing", () => {
    const encoded = `${uri}?a=b%3Ac`;
    expect(verifyHubspotSignature({ method: "POST", uri: encoded, rawBody, timestamp: String(now), signature: sign(`${uri}?a=b:c`, now) }, secret, now)).toBe(true);
  });
});

describe("host allowlists", () => {
  it("only trusts Zoho's own accounts and API hosts", () => {
    expect(isZohoAccountsServer("https://accounts.zoho.in")).toBe(true);
    expect(isZohoAccountsServer("https://accounts.zoho.com/")).toBe(true);
    expect(isZohoAccountsServer("https://accounts.zoho.in.evil.com")).toBe(false);
    expect(isZohoAccountsServer("http://accounts.zoho.in")).toBe(false);
    expect(isZohoApiDomain("https://www.zohoapis.eu")).toBe(true);
    expect(isZohoApiDomain("https://www.zohoapis.com.evil.io")).toBe(false);
    expect(isZohoApiDomain(null)).toBe(false);
  });
  it("only trusts Salesforce instance hosts", () => {
    expect(isSalesforceInstance("https://acme.my.salesforce.com")).toBe(true);
    expect(isSalesforceInstance("https://acme.my.salesforce.com.evil.com")).toBe(false);
    expect(isSalesforceInstance("http://acme.my.salesforce.com")).toBe(false);
  });
});

describe("soqlString", () => {
  it("escapes quotes and backslashes", () => {
    expect(soqlString("o'brien@x.com")).toBe("'o\\'brien@x.com'");
    expect(soqlString("a\\' OR Name != '")).toBe("'a\\\\\\' OR Name != \\''");
  });
});
