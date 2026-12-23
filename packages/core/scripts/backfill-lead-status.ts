/**
 * Moves existing leads onto the sales / operation status model. Run a dry run first:
 *   pnpm --filter @ashniva/core exec tsx scripts/backfill-lead-status.ts --dry-run [--workspace <id>]
 *   pnpm --filter @ashniva/core exec tsx scripts/backfill-lead-status.ts [--workspace <id>]
 * Safe to run again: it only touches leads with no sales status. It sends no ad conversion and no CRM write-back.
 */
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

async function main() {
  const { backfillLeadStatusModel } = await import("../src/lead-status-backfill");
  const args = process.argv.slice(2);
  const wsAt = args.indexOf("--workspace");
  const result = await backfillLeadStatusModel({ dryRun: args.includes("--dry-run"), workspaceId: wsAt >= 0 ? args[wsAt + 1] : undefined });
  console.log(args.includes("--dry-run") ? "Dry run, nothing changed." : "Done.", JSON.stringify(result));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
