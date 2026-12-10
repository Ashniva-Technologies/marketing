"use client";

import type { ConversionOverviewDTO } from "@ashniva/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { useGoogleConversions } from "./api";

/** Won leads back to Google Ads as offline conversions. Only leads whose visitor arrived from a Google ad click on the tracked website can be matched. */
export function GoogleConversionsCard({ workspaceId, google, canConfigure }: { workspaceId: string; google: NonNullable<ConversionOverviewDTO["google"]>; canConfigure: boolean }) {
  const save = useGoogleConversions(workspaceId);
  const [account, setAccount] = useState(google.adAccountId ?? google.accounts[0]?.id ?? "");
  const [action, setAction] = useState(google.conversionActionId ?? "");
  const [privacy, setPrivacy] = useState(google.privacyAccepted);
  const valid = Boolean(account) && /^\d{5,20}$/.test(action);
  const run = (enabled: boolean) => save.mutate({ adAccountId: account, conversionActionId: action, mappings: google.mappings, enabled, privacyAccepted: privacy }, { onSuccess: () => toast.success(enabled ? "Sending to Google is on" : "Saved") });
  return (
    <SectionCard rise title="Google Ads" description="Tell Google which clicks turned into good leads, so it finds more of them. Needs the Google click id the visitor left on your tracked website, and an offline conversion action created in Google Ads.">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <select aria-label="Google Ads account" value={account} disabled={!canConfigure} onChange={(e) => setAccount(e.target.value)} className="h-10 rounded-lg border border-input bg-card px-2 text-sm">
            {google.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <Input aria-label="Conversion action ID" className="w-60" inputMode="numeric" disabled={!canConfigure} value={action} onChange={(e) => setAction(e.target.value)} placeholder="Conversion action ID (ctId)" />
        </div>
        <label className="flex items-start gap-2 text-[0.8125rem] text-muted-foreground"><input className="mt-1" type="checkbox" checked={privacy} disabled={!canConfigure} onChange={(e) => setPrivacy(e.target.checked)} />My privacy policy covers sharing lead outcomes with Google.</label>
        {google.pausedAt && <p className="text-sm text-destructive">Sending paused: {google.pauseReason}</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canConfigure || !valid || !privacy || save.isPending} onClick={() => run(true)}>{google.enabled ? "Save" : "Turn on"}</Button>
          {google.enabled && <Button variant="outline" disabled={!canConfigure || save.isPending} onClick={() => run(false)}>Turn off</Button>}
        </div>
      </div>
    </SectionCard>
  );
}
