import { describe, expect, it } from "vitest";
import { SCREENS } from "./agent-app-map";
import { HELP_ARTICLES } from "./agent-help";
import { KNOWLEDGE } from "./agent-knowledge";
import { bestMatch } from "./agent-match";
import { guessHelp, recipeFrom, writtenInHinglish } from "./agent-memory";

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

describe("the app guide as a whole", () => {
  const owner = (q: string) => guessHelp("OWNER", q)?.answer ?? "";

  it("answers looser Hinglish wording as a marked guess", () => {
    expect(owner("kisi member ko hatana hai")).toContain("remove a team member");
    expect(owner("call recording kaha milegi")).toContain("call recordings");
  });

  it("answers a Hinglish question in English", () => {
    for (const q of ["kisi member ko hatana hai", "call recording kaha milegi", "password bhul gaya"]) {
      expect(owner(q), q).not.toBe("");
      expect(writtenInHinglish(owner(q)), q).toBe(false);
    }
    expect(guessHelp("ANALYST", "team member kaise add karu")!.answer).toContain("Your role (Analyst)");
  });

  it("shows only English: every answer, and the first wording of every question", () => {
    const hindi = /\b(kya|kaise|kese|kaha|kahan|kaun|kaunsa|kab|kyu|kyon|hai|hain|nahi|kare|karu|karna|karo|banao|banaye|dekhe|dekho|batao|milega|milegi|ka|ki|ke|ko|mein|aur|wala|matlab)\b/i;
    for (const a of [...HELP_ARTICLES, ...KNOWLEDGE]) {
      expect(a.ask[0], a.ask[0]).not.toMatch(hindi);
      expect(a.en, a.ask[0]).not.toMatch(hindi);
      expect(a, a.ask[0]).not.toHaveProperty("hi");
    }
    for (const s of SCREENS) expect(`${s.name} ${s.what}`).not.toMatch(hindi);
  });

  it("spots an answer saved in Hinglish, not an English one", () => {
    expect(writtenInHinglish("Is hafte Meta ka CPL badh gaya kyunki CTR aadha ho gaya.")).toBe(true);
    expect(writtenInHinglish("Meta's CPL rose this week because the click rate fell by half.")).toBe(false);
  });

  it("leaves questions about this workspace's numbers to the AI", () => {
    for (const q of ["Is hafte Meta ka CPL kyon badha?", "aaj kitna spend hua", "kaunsa campaign sabse accha chal raha hai", "pichle mahine ki leads kitni thi", "diwali offer kab chalana chahiye"]) expect(guessHelp("OWNER", q), q).toBeNull();
  });
});
