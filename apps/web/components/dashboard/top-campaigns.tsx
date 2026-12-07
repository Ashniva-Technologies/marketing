import type { CampaignRowDTO } from "@ashniva/shared";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { StatusDot } from "@/components/metrics";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { money, multiple, number } from "@/lib/format";

export function TopCampaigns({
  campaigns,
  workspaceId,
  currency,
}: {
  campaigns: CampaignRowDTO[];
  workspaceId: string;
  currency: string;
}) {
  return (
    <SectionCard
      rise
      flush
      title="Top campaigns"
      description="Highest spend in the selected period"
      action={
        <Button asChild variant="outline" size="sm">
          <Link href={`/w/${workspaceId}/campaigns`}>
            View all <ArrowRight />
          </Link>
        </Button>
      }
    >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-5">Campaign</TableHead>
              <TableHead className="hidden md:table-cell">Status</TableHead>
              <TableHead className="text-right">Spend</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Conv.</TableHead>
              <TableHead className="hidden text-right lg:table-cell">Cost / conv.</TableHead>
              <TableHead className="pr-5 text-right">ROAS</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  No campaign spend in this period.
                </TableCell>
              </TableRow>
            )}
            {campaigns.map((c) => (
              <TableRow key={c.id} className="group">
                <TableCell className="max-w-[300px] min-w-[210px] pl-5">
                  <Link href={`/w/${workspaceId}/campaigns/${c.id}`} className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none">
                    <PlatformIcon platform={c.platform} size="sm" />
                    <span className="truncate font-semibold transition-colors group-hover:text-primary-ink">
                      {c.name}
                    </span>
                  </Link>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <StatusDot status={c.status} />
                </TableCell>
                <TableCell className="text-right font-medium tabular">{money(c.metrics.spend, currency)}</TableCell>
                <TableCell className="hidden text-right tabular sm:table-cell">{number(c.metrics.conversions, { decimals: 0 })}</TableCell>
                <TableCell className="hidden text-right tabular lg:table-cell">{money(c.metrics.cpa, currency, { decimals: 0 })}</TableCell>
                <TableCell className="pr-5 text-right tabular">{multiple(c.metrics.roas)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
    </SectionCard>
  );
}
