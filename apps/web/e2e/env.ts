/**
 * One place for the e2e stack's ports and environment. The stack never touches the developer's
 * database, Redis DB or ports: its own Postgres database (name contains "_test", like the vitest
 * ones), Redis DB 14, API on 4200 and the web app on 3250.
 */
import path from "node:path";

export const API_PORT = 4200;
export const WEB_PORT = 3250;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;
export const ROOT = path.resolve(__dirname, "../../..");
export const AUTH_DIR = path.join(__dirname, ".auth");
export const SEED_FILE = path.join(AUTH_DIR, "seed.json");
export const STORAGE_STATE = path.join(AUTH_DIR, "user.json");

export const E2E_DB_NAME = "ashniva_test_e2e";

/** The local test Postgres, as vitest finds it (TEST_DATABASE_URL, else .env's server with the e2e database name). */
export function e2eDatabaseUrl(fsRead: (f: string) => string | undefined): string {
  const base = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  const fromEnvFile = fsRead(path.join(ROOT, ".env"))
    ?.split("\n")
    .find((l) => l.startsWith("DATABASE_URL="))
    ?.slice("DATABASE_URL=".length)
    .trim()
    .replace(/^["']|["']$/g, "");
  const u = new URL(base ?? fromEnvFile ?? "postgresql://ashniva:ashniva@127.0.0.1:5434/postgres");
  u.pathname = `/${E2E_DB_NAME}`;
  return u.toString();
}

export function stackEnv(databaseUrl: string): Record<string, string> {
  return {
    NODE_ENV: "development",
    LOG_LEVEL: "warn",
    DATABASE_URL: databaseUrl,
    REDIS_URL: process.env.E2E_REDIS_URL ?? "redis://127.0.0.1:6379/14",
    WEB_URL,
    API_URL,
    API_PORT: String(API_PORT),
    JWT_ACCESS_SECRET: "e2e-access-secret-e2e-access-secret-0001",
    JWT_REFRESH_SECRET: "e2e-refresh-secret-e2e-refresh-secret-01",
    OAUTH_STATE_SECRET: "e2e-oauth-state-secret-e2e-oauth-state-1",
    TOKEN_ENCRYPTION_KEY: "0".repeat(63) + "1",
    SUPER_ADMIN_EMAILS: "operator@example.test",
    UPLOAD_DIR: "/tmp/ashniva-e2e-uploads",
    EMAIL_PROVIDER: "",
    SMTP_HOST: "",
    RESEND_API_KEY: "",
    RAZORPAY_KEY_ID: "",
    RAZORPAY_KEY_SECRET: "",
    RAZORPAY_WEBHOOK_SECRET: "",
    AI_API_KEY: "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}
