import type { ApprovalCommentDTO, ApprovalSnapshot } from "@ashniva/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApprovalSnapshotView, ApprovalStatusBadge, ApprovalThread, ChangesList, pinNumbers } from "./approval-view";

const comment = (over: Partial<ApprovalCommentDTO>): ApprovalCommentDTO => ({
  id: "c1",
  version: 1,
  parentId: null,
  authorName: "Cara",
  fromClient: true,
  mine: false,
  body: "Hello",
  decision: null,
  pin: null,
  createdAt: "2027-01-05T10:00:00.000Z",
  ...over,
});

const snapshot: ApprovalSnapshot = {
  kind: "CREATIVE",
  media: [{ id: "m1", url: "https://cdn.test/a.png", type: "IMAGE", width: 100, height: 100, name: "a.png" }],
};

describe("ApprovalSnapshotView", () => {
  it("draws numbered pins where clients put them", () => {
    const comments = [comment({ id: "c1", body: "Logo", pin: { mediaId: "m1", x: 0.25, y: 0.5 } }), comment({ id: "c2", body: "No pin" }), comment({ id: "c3", body: "Text", pin: { mediaId: "m1", x: 0.9, y: 0.1 } })];
    render(<ApprovalSnapshotView snapshot={snapshot} comments={comments} />);
    const one = screen.getByTitle("Logo");
    expect(one).toHaveTextContent("1");
    expect(one.style.left).toBe("25%");
    expect(screen.getByTitle("Text")).toHaveTextContent("2");
    expect(pinNumbers(comments).get("c2")).toBeUndefined();
  });

  it("in pin mode a click on the image gives its position as fractions", () => {
    const onPin = vi.fn();
    render(<ApprovalSnapshotView snapshot={snapshot} pinMode onPin={onPin} />);
    const frame = screen.getByAltText("a.png").parentElement!;
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(frame, { clientX: 50, clientY: 75 });
    expect(onPin).toHaveBeenCalledWith({ mediaId: "m1", x: 0.25, y: 0.75 });
  });

  it("shows ad copy options and budget changes", () => {
    render(
      <ApprovalSnapshotView
        snapshot={{
          kind: "BUDGET",
          copy: [{ headline: "Diwali sale", primaryText: "50% off", description: "", cta: "", url: "" }],
          budget: { campaignName: "Diwali", platform: "META", currency: "INR", changes: [{ campaignName: "Diwali", action: "Increase daily budget by 15%", from: 1000, to: 1150 }] },
        }}
      />,
    );
    expect(screen.getByText("Diwali sale")).toBeInTheDocument();
    expect(screen.getByText("Increase daily budget by 15%")).toBeInTheDocument();
  });
});

describe("thread, changes and status", () => {
  it("nests replies under their comment and offers a reply box", async () => {
    const onReply = vi.fn().mockResolvedValue(undefined);
    render(<ApprovalThread comments={[comment({ id: "p", body: "Bigger logo", decision: "CHANGES_REQUESTED" }), comment({ id: "r", parentId: "p", body: "On it", fromClient: false, authorName: "Agency" })]} onReply={onReply} />);
    expect(screen.getByText("Asked for changes")).toBeInTheDocument();
    expect(screen.getByText("On it")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Reply" }), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(onReply).toHaveBeenCalledWith("p", "Thanks");
  });

  it("lists what changed and says what the client must do", () => {
    render(
      <>
        <ChangesList changes={[{ field: "Copy 1 › headline", from: "Old", to: "New" }]} />
        <ApprovalStatusBadge status="PENDING" client />
      </>,
    );
    expect(screen.getByText("What changed")).toBeInTheDocument();
    expect(screen.getByText("Old")).toBeInTheDocument();
    expect(screen.getByText("Needs your approval")).toBeInTheDocument();
  });
});
