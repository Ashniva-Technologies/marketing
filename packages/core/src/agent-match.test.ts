import { describe, expect, it } from "vitest";
import { HELP_ARTICLES } from "./agent-help";
import { bestMatch } from "./agent-match";
import { recipeFrom } from "./agent-memory";

const find = (q: string) => bestMatch(q, HELP_ARTICLES, (a) => a.ask)?.ask[0];

describe("matching a question", () => {
  it("finds the same question asked in other words", () => {
    expect(find("meta ad account kese jode")).toBe(HELP_ARTICLES[0]!.ask[0]);
    expect(find("password bhul gaya")).toBe("I forgot my password");
    expect(find("bhai team member kaise add karu")).toBe("How do I add a team member?");
  });

  it("never answers when one deciding word differs", () => {
    for (const q of ["Google ad account kaise jode?", "campaign kaise delete kare?", "Is hafte Meta ka CPL kyon badha?", "lead kyu aa rahi hai"]) expect(find(q), q).toBeUndefined();
  });

  it("asks for each article by its own wording", () => {
    for (const a of HELP_ARTICLES) for (const q of a.ask) expect(find(q), q).toBe(a.ask[0]);
  });
});

describe("remembering which data to read", () => {
  const call = (args: object) => [{ tool: "ad_metrics" as const, args: JSON.stringify(args) }];

  it("keeps a named period instead of fixed days", () => {
    expect(recipeFrom("pichle hafte ka spend", call({ from: "2026-12-07", to: "2026-12-13" }), "2026-12-17")?.calls[0]).toMatchObject({ period: "last_week" });
  });

  it("refuses what could mean something else later", () => {
    expect(recipeFrom("spend kitna", call({ from: "2026-12-03", to: "2026-12-09" }), "2026-12-17")).toBeNull();
    // On a Monday "today" and "this week" are the same days.
    expect(recipeFrom("spend kitna", call({ from: "2026-12-14", to: "2026-12-14" }), "2026-12-14")).toBeNull();
    expect(recipeFrom("spend kyu badha", call({}), "2026-12-17")).toBeNull();
  });
});
