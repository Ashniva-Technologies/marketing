/** Playwright's first web server: prepares the e2e database, then runs the real API against it on port 4200. */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT, e2eDatabaseUrl, stackEnv } from "./env";

const env = { ...process.env, ...stackEnv(e2eDatabaseUrl((f) => (existsSync(f) ? readFileSync(f, "utf8") : undefined))) } as NodeJS.ProcessEnv;
const tsx = path.join(ROOT, "apps/api/node_modules/.bin/tsx");

const prep = spawnSync(tsx, [path.join(__dirname, "prepare-db.ts")], { cwd: path.join(ROOT, "apps/api"), env, stdio: "inherit" });
if (prep.status !== 0) process.exit(prep.status ?? 1);

const api = spawn(tsx, ["src/index.ts"], { cwd: path.join(ROOT, "apps/api"), env, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => api.kill(sig));
api.on("exit", (code) => process.exit(code ?? 0));
