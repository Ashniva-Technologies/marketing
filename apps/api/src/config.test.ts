import { afterEach, describe, expect, it, vi } from "vitest";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
  OAUTH_STATE_SECRET: "c".repeat(32),
  TOKEN_ENCRYPTION_KEY: "d".repeat(64),
};

async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...base, ...env })) vi.stubEnv(k, v);
  const exit = vi.spyOn(process, "exit").mockImplementation((() => { throw new Error("exit"); }) as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { config } = await import("./config");
  try {
    return { cfg: config(), exited: false };
  } catch {
    return { cfg: null, exited: exit.mock.calls.length > 0 };
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("config in production", () => {
  it("refuses a localhost or plain-http WEB_URL", async () => {
    expect((await load({ NODE_ENV: "production", WEB_URL: "http://localhost:3100" })).exited).toBe(true);
    expect((await load({ NODE_ENV: "production", WEB_URL: "http://ads.example.com" })).exited).toBe(true);
    expect((await load({ NODE_ENV: "production", WEB_URL: "https://localhost:3100" })).exited).toBe(true);
  });

  it("starts with a public https WEB_URL, and outside production with localhost", async () => {
    expect((await load({ NODE_ENV: "production", WEB_URL: "https://ads.example.com" })).cfg?.WEB_URL).toBe("https://ads.example.com");
    expect((await load({ NODE_ENV: "development", WEB_URL: "http://localhost:3100" })).cfg?.WEB_URL).toBe("http://localhost:3100");
  });
});
