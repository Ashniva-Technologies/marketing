import { describe, expect, it } from "vitest";
import {
  approvalDecisionSchema,
  clientRequestSchema,
  diffSnapshots,
  fieldLabel,
  isOverdue,
  sendApprovalSchema,
  snapshotThumb,
  stableStringify,
  taskUpdateSchema,
  type ApprovalSnapshot,
} from "./client-work";

const media = (id: string, name: string, type: "IMAGE" | "VIDEO" = "IMAGE") => ({ id, url: `/api/files/${id}`, type, width: 100, height: 100, name });

describe("stableStringify", () => {
  it("gives the same text for the same content in any key order, and skips undefined", () => {
    expect(stableStringify({ b: 1, a: [{ y: 2, x: 1 }], c: undefined })).toBe(stableStringify({ a: [{ x: 1, y: 2 }], b: 1 }));
    expect(stableStringify({ a: [1, 2] })).not.toBe(stableStringify({ a: [2, 1] }));
    expect(stableStringify(null)).toBe("null");
  });
});

describe("diffSnapshots", () => {
  it("has nothing to compare for the first version", () => {
    expect(diffSnapshots(null, { kind: "CREATIVE", media: [media("a", "a.png")] })).toEqual([]);
  });

  it("lists copy changes field by field", () => {
    const prev: ApprovalSnapshot = { kind: "AD_COPY", copy: [{ headline: "Diwali sale", primaryText: "50% off", description: "", cta: "", url: "" }] };
    const next: ApprovalSnapshot = { kind: "AD_COPY", copy: [{ headline: "Diwali mega sale", primaryText: "50% off", description: "Today only", cta: "", url: "" }] };
    expect(diffSnapshots(prev, next)).toEqual([
      { field: "Copy 1 › headline", from: "Diwali sale", to: "Diwali mega sale" },
      { field: "Copy 1 › description", from: null, to: "Today only" },
    ]);
  });

  it("lists added and removed media by name", () => {
    const changes = diffSnapshots({ kind: "CREATIVE", media: [media("a", "old.png")] }, { kind: "CREATIVE", media: [media("b", "new.png")] });
    expect(changes).toEqual([
      { field: "Media", from: null, to: "Added new.png" },
      { field: "Media", from: "Removed old.png", to: null },
    ]);
  });

  it("names draft fields by ad group and ad, ignoring internal keys and ids", () => {
    const draft = (headline: string, budget: number) => ({
      name: "Diwali",
      platform: "META" as const,
      identityName: "Shop",
      payload: { version: 2, adAccountId: "acc1", campaign: { budget }, adGroups: [{ key: "g1", values: { name: "India" }, ads: [{ key: "a1", values: { headline, imageIds: ["x"] } }] }] },
    });
    const changes = diffSnapshots({ kind: "DRAFT", draft: draft("Old", 500) }, { kind: "DRAFT", draft: draft("New", 750) });
    expect(changes).toEqual([
      { field: "campaign › budget", from: "500", to: "750" },
      { field: "Ad group 1 › Ad 1 › headline", from: "Old", to: "New" },
    ]);
  });

  it("shortens long values", () => {
    const long = "x".repeat(500);
    const [c] = diffSnapshots({ kind: "AD_COPY", copy: [{ headline: "", primaryText: "a", description: "", cta: "", url: "" }] }, { kind: "AD_COPY", copy: [{ headline: "", primaryText: long, description: "", cta: "", url: "" }] });
    expect(c!.to!.length).toBeLessThanOrEqual(160);
    expect(c!.to!.endsWith("…")).toBe(true);
  });
});

describe("helpers", () => {
  it("fieldLabel makes builder paths readable", () => {
    expect(fieldLabel("draft › adGroups › 2 › ads › 3 › values › primaryText")).toBe("Ad group 2 › Ad 3 › primaryText");
    expect(fieldLabel("budget › 1 › to")).toBe("Budget change 1 › to");
  });
  it("isOverdue: past due and not done", () => {
    const now = new Date("2027-01-10T10:00:00Z");
    expect(isOverdue("2027-01-10T09:00:00Z", false, now)).toBe(true);
    expect(isOverdue("2027-01-10T09:00:00Z", true, now)).toBe(false);
    expect(isOverdue(null, false, now)).toBe(false);
    expect(isOverdue("2027-01-11T09:00:00Z", false, now)).toBe(false);
  });
  it("snapshotThumb picks the first image", () => {
    expect(snapshotThumb({ kind: "CREATIVE", media: [media("v", "v.mp4", "VIDEO"), media("i", "i.png")] })).toBe("/api/files/i");
    expect(snapshotThumb({ kind: "AD_COPY", copy: [] })).toBeNull();
  });
});

describe("schemas", () => {
  it("asking for changes needs a comment; approving doesn't", () => {
    expect(approvalDecisionSchema.safeParse({ decision: "CHANGES_REQUESTED", version: 1 }).success).toBe(false);
    expect(approvalDecisionSchema.safeParse({ decision: "CHANGES_REQUESTED", version: 1, comment: "Bigger logo" }).success).toBe(true);
    expect(approvalDecisionSchema.safeParse({ decision: "APPROVED", version: 1 }).success).toBe(true);
    expect(approvalDecisionSchema.safeParse({ decision: "APPROVED", version: 1, pin: { mediaId: "m", x: 1.2, y: 0 } }).success).toBe(false);
  });
  it("an approval needs a known kind and a title; at most 10 items", () => {
    expect(sendApprovalSchema.safeParse({ kind: "CREATIVE", title: " " }).success).toBe(false);
    expect(sendApprovalSchema.safeParse({ kind: "VIDEO", title: "x" }).success).toBe(false);
    expect(sendApprovalSchema.safeParse({ kind: "CREATIVE", title: "x", creativeIds: Array.from({ length: 11 }, (_, i) => `c${i}`) }).success).toBe(false);
  });
  it("a request's due date may be a date or a date-time; empty means none", () => {
    expect(clientRequestSchema.parse({ title: "Diwali", dueAt: "" }).dueAt).toBeUndefined();
    expect(clientRequestSchema.parse({ title: "Diwali", dueAt: "2027-01-20" }).dueAt).toBe("2027-01-20");
    expect(clientRequestSchema.safeParse({ title: "Diwali", dueAt: "next week" }).success).toBe(false);
    expect(clientRequestSchema.parse({ title: "Diwali" })).toMatchObject({ priority: "NORMAL", description: "" });
  });
  it("task updates only take known statuses", () => {
    expect(taskUpdateSchema.safeParse({ status: "WAITING_CLIENT" }).success).toBe(true);
    expect(taskUpdateSchema.safeParse({ status: "BLOCKED" }).success).toBe(false);
  });
});
