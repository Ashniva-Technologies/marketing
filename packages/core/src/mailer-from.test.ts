import { afterEach, describe, expect, it } from "vitest";
import { fromHeader } from "./mailer";

describe("sender name", () => {
  const before = process.env.EMAIL_FROM;
  afterEach(() => {
    process.env.EMAIL_FROM = before;
  });

  it("keeps the configured address and swaps the display name", () => {
    process.env.EMAIL_FROM = "Ashniva Ads <no-reply@mail.ashniva.com>";
    expect(fromHeader()).toBe("Ashniva Ads <no-reply@mail.ashniva.com>");
    expect(fromHeader("Acme Reports")).toBe('"Acme Reports" <no-reply@mail.ashniva.com>');
    process.env.EMAIL_FROM = "alerts@example.test";
    expect(fromHeader("Acme")).toBe('"Acme" <alerts@example.test>');
  });

  it("drops characters that could break the header", () => {
    process.env.EMAIL_FROM = "App <a@example.test>";
    expect(fromHeader('Acme" <evil@x.test>\r\nBcc: y')).toBe('"Acme evil@x.testBcc: y" <a@example.test>');
    expect(fromHeader("  ")).toBe("App <a@example.test>");
  });
});
