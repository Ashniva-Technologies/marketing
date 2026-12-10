import { describe, expect, it } from "vitest";
import { sniffBrandFile } from "./onboarding";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');

describe("brand kit file checks", () => {
  it("decides the type from the bytes", () => {
    expect(sniffBrandFile("logo", PNG)).toEqual({ mime: "image/png", image: true });
    expect(sniffBrandFile("logo", SVG)).toEqual({ mime: "image/svg+xml", image: false });
    // SVG isn't a product photo, and a PDF isn't a logo.
    expect(sniffBrandFile("product", SVG)).toBeNull();
    expect(sniffBrandFile("logo", Buffer.from("%PDF-1.7"))).toBeNull();
    expect(sniffBrandFile("guidelines", Buffer.from("%PDF-1.7"))).toEqual({ mime: "application/pdf", image: false });
    expect(sniffBrandFile("guidelines", Buffer.from("<html>"))).toBeNull();
  });

  it("knows font files by their signature", () => {
    expect(sniffBrandFile("font", Buffer.from([0, 1, 0, 0, 0, 0]))).toEqual({ mime: "font/ttf", image: false });
    expect(sniffBrandFile("font", Buffer.from("OTTO1234"))).toEqual({ mime: "font/otf", image: false });
    expect(sniffBrandFile("font", Buffer.from("wOF2abcd"))).toEqual({ mime: "font/woff2", image: false });
    expect(sniffBrandFile("font", PNG)).toBeNull();
  });
});
