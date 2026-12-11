import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { mergeCall } from "./call-tracking";
import { ipAllowed, parseProviderTime, readExotelEvent, readTwilioEvent, recordingRequest, twilioForwardTwiml, twilioSignature, verifyTwilioSignature, type TelephonyCreds } from "./telephony";

const SID = `AC${"1".repeat(32)}`;
const twilio: TelephonyCreds = { provider: "twilio", accountSid: SID, apiKey: null, secret: "tok", apiHost: null };
const exotel: TelephonyCreds = { provider: "exotel", accountSid: "acme", apiKey: "key", secret: "tok", apiHost: "api.in.exotel.com" };

describe("Twilio signatures", () => {
  it("signs the URL plus the sorted parameters with HMAC-SHA1 of the auth token", () => {
    const url = "https://example.com/api/inbound/telephony/ct_live_x?x=1";
    const params = { To: "+1800", From: "+1234", CallSid: "CA1" };
    const want = createHmac("sha1", "secret").update(`${url}CallSidCA1From+1234To+1800`).digest("base64");
    expect(twilioSignature("secret", url, params)).toBe(want);
    expect(verifyTwilioSignature("secret", want, ["https://other.test/x", url], params)).toBe(true);
    expect(verifyTwilioSignature("secret", want, [url], { ...params, To: "+1801" })).toBe(false);
    expect(verifyTwilioSignature("secret", undefined, [url], params)).toBe(false);
  });
});

describe("reading webhooks", () => {
  it("takes the <Dial> outcome over the caller's own leg", () => {
    const ev = readTwilioEvent({ CallSid: "CA1", From: "+91981", To: "+91804", CallStatus: "completed", DialCallStatus: "no-answer", DialCallDuration: "0", Direction: "inbound" })!;
    expect(ev).toMatchObject({ externalId: "CA1", status: "missed", statusFrom: "dial", durationSec: 0, outbound: false });
    expect(readTwilioEvent({ CallSid: "CA2", Direction: "outbound-api", CallStatus: "ringing" })).toMatchObject({ outbound: true, status: "ringing" });
    expect(readTwilioEvent({ CallSid: "CA3", RecordingStatus: "in-progress", RecordingUrl: "https://api.twilio.com/x" })!.recordingUrl).toBeUndefined();
    expect(readTwilioEvent({ From: "+1" })).toBeNull();
  });

  it("reads Exotel's StatusCallback and Passthru, with IST times", () => {
    const status = readExotelEvent({ CallSid: "e1", Status: "no-answer", From: "0981", To: "0804", StartTime: "2026-12-09 10:30:00", Direction: "inbound", Legs: [{ OnCallDuration: 10 }, { OnCallDuration: 0 }] })!;
    expect(status).toMatchObject({ status: "missed", from: "0981", to: "0804" });
    expect(status.startedAt!.toISOString()).toBe("2026-12-09T05:00:00.000Z");
    const passthru = readExotelEvent({ CallSid: "e2", CallFrom: "0981", CallTo: "0804", CallType: "client-hangup", Direction: "incoming" })!;
    expect(passthru).toMatchObject({ status: "missed", exophone: "0804", outbound: false });
    expect(readExotelEvent({ CallSid: "e3", DialCallStatus: "completed", DialCallDuration: "40" })).toMatchObject({ status: "answered", statusFrom: "dial", durationSec: 40 });
    expect(parseProviderTime("2999-01-01 00:00:00", "+05:30", new Date("2026-01-01T00:00:00Z"))!.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("merges a call's webhooks without letting a later leg undo an outcome", () => {
    const first = mergeCall(null, { externalId: "x", outbound: false, status: "missed", statusFrom: "dial", durationSec: 0, from: "+1" });
    expect(first).toMatchObject({ status: "missed", answered: false, fromNumber: "+1" });
    const later = mergeCall({ ...first, recordingUrl: null }, { externalId: "x", outbound: false, status: "answered", statusFrom: "call", durationSec: 30 });
    expect(later).toMatchObject({ status: "missed", durationSec: 30 });
    const rec = mergeCall({ ...later, recordingUrl: null }, { externalId: "x", outbound: false, recordingUrl: "https://api.twilio.com/r" });
    expect(rec.recordingUrl).toBe("https://api.twilio.com/r");
  });
});

describe("recordings", () => {
  it("only fetches from the provider's own hosts, with credentials only for them", () => {
    expect(recordingRequest(twilio, `https://api.twilio.com/2010-04-01/Accounts/${SID}/Recordings/RE1`)).toMatchObject({ url: `https://api.twilio.com/2010-04-01/Accounts/${SID}/Recordings/RE1.mp3` });
    expect(recordingRequest(twilio, `https://api.twilio.com/2010-04-01/Accounts/ACother/Recordings/RE1`)).toBeNull();
    expect(recordingRequest(twilio, "https://evil.test/Recordings/RE1")).toBeNull();
    expect(recordingRequest(twilio, `http://api.twilio.com/2010-04-01/Accounts/${SID}/Recordings/RE1`)).toBeNull();
    expect(recordingRequest(exotel, "https://recordings.exotel.com/a.mp3")!.authorization).toMatch(/^Basic /);
    expect(recordingRequest(exotel, "https://s3-ap-southeast-1.amazonaws.com/b/a.mp3")!.authorization).toBeNull();
    expect(recordingRequest(exotel, "https://169.254.169.254/latest")).toBeNull();
  });

  it("forwards with a recorded <Dial>, escaping what goes into the TwiML", () => {
    const xml = twilioForwardTwiml({ forwardTo: "+919810000001", record: true, actionUrl: "https://a.test/x?a=1&b=2" });
    expect(xml).toContain('action="https://a.test/x?a=1&amp;b=2"');
    expect(xml).toContain("<Number>+919810000001</Number>");
    expect(twilioForwardTwiml({ forwardTo: null, record: false, actionUrl: "x" })).toContain("<Hangup/>");
  });
});

describe("source IPs", () => {
  it("matches IPs and IPv4 ranges; an empty list allows any", () => {
    expect(ipAllowed("1.2.3.4", "")).toBe(true);
    expect(ipAllowed("::ffff:203.0.113.9", "203.0.113.0/24")).toBe(true);
    expect(ipAllowed("203.0.114.9", "203.0.113.0/24, 10.0.0.1")).toBe(false);
    expect(ipAllowed("10.0.0.1", "203.0.113.0/24, 10.0.0.1")).toBe(true);
    expect(ipAllowed(null, "10.0.0.1")).toBe(false);
  });
});
