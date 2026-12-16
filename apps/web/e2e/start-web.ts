/**
 * Playwright's second web server: the web app on port 3250, proxying /api to the e2e API. It runs a production build
 * (next dev would fight the developer's own dev server for the .next/dev lock). Set E2E_SKIP_BUILD=1 to reuse the last build.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT, WEB_PORT, e2eDatabaseUrl, stackEnv } from "./env";

const web = path.join(ROOT, "apps/web");
const env = { ...process.env, ...stackEnv(e2eDatabaseUrl((f) => (existsSync(f) ? readFileSync(f, "utf8") : undefined))), NODE_ENV: "production" } as NodeJS.ProcessEnv;
const next = path.join(web, "node_modules/.bin/next");

if (process.env.E2E_SKIP_BUILD !== "1" || !existsSync(path.join(web, ".next/BUILD_ID"))) {
  const built = spawnSync(next, ["build"], { cwd: web, env, stdio: "inherit" });
  if (built.status !== 0) process.exit(built.status ?? 1);
}
const server = spawn(next, ["start", "--port", String(WEB_PORT)], { cwd: web, env, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => server.kill(sig));
server.on("exit", (code) => process.exit(code ?? 0));
