import { describe, expect, it } from "vitest";
import { imageAddressProblem } from "./page-editor";

describe("image address checks", () => {
  it("says nothing for an empty box, an upload or a direct https picture", () => {
    expect(imageAddressProblem("")).toBeNull();
    expect(imageAddressProblem("/api/files/landing/org1/abc.webp")).toBeNull();
    expect(imageAddressProblem("https://cdn.example.com/photo.jpg?w=800")).toBeNull();
  });

  it("refuses http:// and non-addresses with a clear reason", () => {
    expect(imageAddressProblem("http://example.com/a.png")).toMatchObject({ tone: "error", text: expect.stringContaining("https://") });
    expect(imageAddressProblem("photo.jpg")).toMatchObject({ tone: "error" });
    expect(imageAddressProblem("javascript:alert(1)")).toMatchObject({ tone: "error" });
  });

  it("warns about a link that is a web page rather than a picture file", () => {
    expect(imageAddressProblem("https://drive.google.com/file/d/abc/view")).toMatchObject({ tone: "warn", text: expect.stringContaining("Google Drive") });
  });
});
