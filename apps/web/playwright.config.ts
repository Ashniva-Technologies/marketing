import { defineConfig, devices } from "@playwright/test";
import { API_PORT, STORAGE_STATE, WEB_PORT, WEB_URL } from "./e2e/env";

/**
 * End-to-end tests for Dashboards (Studio). They run against their own stack: a throwaway Postgres database
 * (ashniva_test_e2e), Redis DB 14, the API on 4200 and a production build of the web app on 3250, so a developer's
 * dev servers and data are never touched. `pnpm --filter @ashniva/web e2e` (E2E_SKIP_BUILD=1 reuses the last build).
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: /\.spec\.ts$/,
  testIgnore: "**/._*", // AppleDouble files macOS leaves on external drives
  globalSetup: "./e2e/global-setup.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/.report" }]],
  outputDir: "e2e/.results",
  use: { baseURL: WEB_URL, trace: "retain-on-failure", screenshot: "only-on-failure", viewport: { width: 1440, height: 900 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, storageState: STORAGE_STATE } }],
  webServer: [
    { command: "../api/node_modules/.bin/tsx e2e/start-api.ts", port: API_PORT, timeout: 240_000, reuseExistingServer: false, stdout: "pipe", stderr: "pipe" },
    { command: "../api/node_modules/.bin/tsx e2e/start-web.ts", port: WEB_PORT, timeout: 900_000, reuseExistingServer: false, stdout: "pipe", stderr: "pipe" },
  ],
});
