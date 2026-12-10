import { money, multiple } from "@/lib/format";
import type { LeadRoiResponse } from "@ashniva/shared";

/** Plain-language lines about the report, most important first. */
export function roiInsights(r: LeadRoiResponse, max = 4): string[] {
  const out: string[] = [];
  const cur = r.currency;
  if (r.wonWithoutValue > 0) {
    out.push(`${r.wonWithoutValue} won ${r.wonWithoutValue === 1 ? "lead has" : "leads have"} no value yet. Add what each was worth to see your true ROAS.`);
  }
  const spent = r.byCampaign.filter((c) => c.spend > 0);
  const avg = r.totals.costPerQualified;
  if (avg && spent.length > 1) {
    const costly = spent
      .filter((c) => c.costPerQualified != null && c.costPerQualified >= avg * 1.5)
      .sort((a, b) => b.costPerQualified! / avg - a.costPerQualified! / avg)
      .slice(0, 2);
    for (const c of costly) out.push(`${c.name}: ${money(c.costPerQualified!, cur)} per qualified lead, ${(Math.round((c.costPerQualified! / avg) * 10) / 10).toString()}x your average.`);
  }
  for (const c of spent.filter((c) => c.qualified === 0 && c.leads > 0).sort((a, b) => b.spend - a.spend).slice(0, 1)) {
    out.push(`${c.name} spent ${money(c.spend, cur)} for ${c.leads} ${c.leads === 1 ? "lead" : "leads"}, none of them qualified.`);
  }
  const floor = r.breakEvenRoas ?? 1;
  const losing = spent.filter((c) => c.won > 0 && c.wonWithoutValue < c.won && c.roas != null && c.roas < floor).sort((a, b) => a.roas! - b.roas!)[0];
  if (losing) out.push(`${losing.name} returns ${multiple(losing.roas!)} on its ad spend; it needs ${multiple(floor)} to ${r.breakEvenRoas != null ? "break even at your margin" : "cover its spend"}.`);
  const best = spent.filter((c) => c.roas != null && c.revenue > 0).sort((a, b) => b.roas! - a.roas!)[0];
  if (best && spent.length > 1 && best.roas! >= floor) out.push(`${best.name} is your best earner: ${multiple(best.roas!)} back on ${money(best.spend, cur)} spent.`);
  return out.slice(0, max);
}
