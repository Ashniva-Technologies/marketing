/**
 * All tester demo data in one go: the base demo login and sample ad data (scripts/seed.ts must have run first),
 * then agency / client-portal data and leads / marketing / AI data for "Ashniva Retail". Safe to run again.
 *
 *   . .data/tester/env.sh && pnpm --filter @ashniva/core seed:demo
 */
import { loadEnv } from "../../src/env";
import { seedAgencyDemo, PORTAL_LAN_HOST, PORTAL_HOST } from "./agency";
import { seedMarketingDemo } from "./marketing";

loadEnv();
const { prisma } = await import("@ashniva/db");
let failed: string[] = [];
try {
  console.log("Agency and client portal demo data…");
  console.log(await seedAgencyDemo(prisma));
  console.log("Leads, marketing and AI demo data…");
  ({ failed } = await seedMarketingDemo(prisma));
  console.log(`Portal: http://${PORTAL_HOST}:3300/login (same Mac) or http://${PORTAL_LAN_HOST}:3300/login (hosts file entry)`);
} finally {
  await prisma.$disconnect();
}
if (failed.length) {
  console.error(`Failed: ${failed.join(", ")}`);
  process.exit(1);
}
console.log("Done.");
