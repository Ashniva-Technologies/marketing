/** Signs the seeded owner in once, through the real login page, and keeps the session for every test. */
import { chromium, type FullConfig } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { AUTH_DIR, SEED_FILE, STORAGE_STATE, WEB_URL } from "./env";

export default async function globalSetup(_config: FullConfig) {
  const seed = JSON.parse(readFileSync(SEED_FILE, "utf8")) as { email: string; password: string; workspaceId: string };
  mkdirSync(AUTH_DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL: WEB_URL });
  await page.goto("/login");
  await page.getByLabel("Work email").fill(seed.email);
  await page.getByLabel("Password", { exact: true }).fill(seed.password);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
  await page.context().storageState({ path: STORAGE_STATE });
  await browser.close();
}
