import { describe, expect, it } from "vitest";
import { SUPPORT_STATUS_LABELS, raiseSupportTicketSchema, supportProgress } from "./support";

describe("supportProgress", () => {
  it.each([
    ["RECEIVED", "PENDING"],
    ["ASSIGNED", "PENDING"],
    ["WAITING_FOR_YOU", "PENDING"],
    ["IN_DEVELOPMENT", "IN_PROGRESS"],
    ["UNDER_TESTING", "IN_PROGRESS"],
    ["AWAITING_YOUR_APPROVAL", "IN_PROGRESS"],
    ["SCHEDULED_FOR_RELEASE", "IN_PROGRESS"],
    ["PUBLISHED_LIVE", "SOLVED"],
    ["COMPLETED", "SOLVED"],
    ["CLOSED", "CLOSED"],
    ["REMOVED", "REMOVED"],
  ])("%s is %s", (status, progress) => {
    expect(supportProgress(status)).toBe(progress);
    expect(SUPPORT_STATUS_LABELS[status]).toBeTruthy();
  });

  it("treats a status it does not know as pending, never solved", () => {
    expect(supportProgress("SOMETHING_NEW")).toBe("PENDING");
  });
});

describe("raiseSupportTicketSchema", () => {
  const ok = { title: "Report stuck", description: "It never finishes.", orgId: "org_1", requestId: "abcd-1234" };
  it("fills in the kind and priority", () => {
    expect(raiseSupportTicketSchema.parse(ok)).toMatchObject({ kind: "SUPPORT", priority: "MEDIUM" });
  });
  it("needs a title, a description, an organization and a request id", () => {
    expect(raiseSupportTicketSchema.safeParse({ ...ok, title: "ab" }).success).toBe(false);
    expect(raiseSupportTicketSchema.safeParse({ ...ok, description: " " }).success).toBe(false);
    expect(raiseSupportTicketSchema.safeParse({ ...ok, orgId: undefined }).success).toBe(false);
    expect(raiseSupportTicketSchema.safeParse({ ...ok, requestId: "x" }).success).toBe(false);
  });
});
