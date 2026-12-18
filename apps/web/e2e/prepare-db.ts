/**
 * Creates the e2e database from scratch (drop, create, migrate) and seeds one Agency organization with a workspace,
 * a signed-in-able owner and 30 days of ad data. Run by start-api.ts with the e2e environment already set.
 * Refuses anything but a database named *_test*.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { AUTH_DIR, ROOT, SEED_FILE } from "./env";

async function main() {
const url = new URL(process.env.DATABASE_URL!);
const dbName = url.pathname.slice(1);
if (!/_test/.test(dbName)) throw new Error(`Refusing to prepare a non-test database: ${dbName}`);

const admin = new URL(url);
admin.pathname = "/postgres";
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
await client.query(`drop database if exists "${dbName}" with (force)`);
await client.query(`create database "${dbName}"`);
await client.end();

execFileSync("pnpm", ["--filter", "@ashniva/db", "exec", "prisma", "migrate", "deploy"], { cwd: ROOT, env: process.env, stdio: "pipe" });

// Imported only now: @ashniva/db reads DATABASE_URL when it loads.
const { prisma } = await import("@ashniva/db");
const { hashPassword } = await import("@ashniva/core");

const PASSWORD = "Password123";
const email = "owner@e2e.example.test";
const owner = await prisma.user.create({ data: { name: "E2E Owner", email, passwordHash: await hashPassword(PASSWORD), emailVerifiedAt: new Date() } });
const org = await prisma.organization.create({
  data: {
    name: "E2E Agency",
    slug: "e2e-agency",
    plan: "AGENCY",
    subscriptionStatus: "ACTIVE",
    aiTokenBalance: 100_000,
    memberships: { create: { userId: owner.id, role: "OWNER" } },
    workspaces: { create: { name: "E2E Workspace", slug: "e2e-ws" } },
  },
  include: { workspaces: true },
});
const workspace = org.workspaces[0]!;

const conn = await prisma.platformConnection.create({ data: { orgId: org.id, platform: "META", mode: "DEMO", externalUserId: "e2e-user", status: "ACTIVE" } });
const account = await prisma.adAccount.create({
  data: { orgId: org.id, connectionId: conn.id, platform: "META", externalId: "act_e2e", name: "E2E Meta", currency: "INR", timezone: "Asia/Kolkata", status: "ACTIVE", workspaceId: workspace.id },
});
const names = ["Festive Sale", "Brand Search", "Retargeting"];
const today = new Date();
for (const [i, name] of names.entries()) {
  const campaign = await prisma.campaign.create({ data: { adAccountId: account.id, platform: "META", externalId: `c-e2e-${i}`, name, status: "ACTIVE" } });
  for (let d = 0; d < 30; d++) {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - d));
    await prisma.metricDaily.create({
      data: {
        date,
        level: "CAMPAIGN",
        entityId: campaign.id,
        adAccountId: account.id,
        campaignId: campaign.id,
        platform: "META",
        impressions: 1000 + i * 100,
        clicks: 40 + i * 5,
        spend: 500 + i * 250,
        conversions: 4 + i,
        conversionValue: 2500 + i * 700,
      },
    });
  }
}
await prisma.$disconnect();

mkdirSync(AUTH_DIR, { recursive: true });
writeFileSync(SEED_FILE, JSON.stringify({ email, password: PASSWORD, workspaceId: workspace.id, orgId: org.id, path: path.relative(ROOT, SEED_FILE) }, null, 2));
console.log(`e2e database ready: ${dbName}`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
