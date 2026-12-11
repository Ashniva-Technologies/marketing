"use client";

import { PLATFORM_INFO, type ConversionOverviewDTO, type GoogleUploadApi, type Platform } from "@ashniva/shared";
import { KeyRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { useAllowDataManager, useGoogleConversions } from "./api";

const API_CHOICES: { value: GoogleUploadApi; label: string; hint: string }[] = [
  { value: "DATA_MANAGER", label: "Data Manager API (recommended)", hint: "Google's current way to send offline conversions and customer lists." },
  { value: "GOOGLE_ADS", label: "Legacy Google Ads API — only if your Google Cloud project is allowlisted", hint: "Google stopped taking new uploads this way in 2026. Keep it only if it already works for you." },
];

/** Won leads back to Google Ads as offline conversions. Only leads whose visitor arrived from a Google ad click on the tracked website can be matched. */
export function GoogleConversionsCard({ workspaceId, google, canConfigure }: { workspaceId: string; google: NonNullable<ConversionOverviewDTO["google"]>; canConfigure: boolean }) {
  const { org } = useWorkspace();
  const save = useGoogleConversions(workspaceId);
  const allow = useAllowDataManager(org.id, workspaceId);
  const [account, setAccount] = useState(google.adAccountId ?? google.accounts[0]?.id ?? "");
  const [action, setAction] = useState(google.conversionActionId ?? "");
  const [privacy, setPrivacy] = useState(google.privacyAccepted);
  const [consent, setConsent] = useState(google.consentGranted);
  const [uploadApi, setUploadApi] = useState<GoogleUploadApi>(google.api);
  const picked = google.accounts.find((a) => a.id === account);
  const needsScope = uploadApi === "DATA_MANAGER" && picked != null && !picked.dataManagerReady;
  const valid = Boolean(account) && /^\d{5,20}$/.test(action);
  const run = (enabled: boolean) =>
    save.mutate(
      { adAccountId: account, conversionActionId: action, mappings: google.mappings, enabled, privacyAccepted: privacy, api: uploadApi, consentGranted: consent },
      { onSuccess: () => toast.success(enabled ? "Sending to Google is on" : "Saved") },
    );
  return (
    <SectionCard rise title="Google Ads" description="Tell Google which clicks turned into good leads, so it finds more of them. Needs the Google click id the visitor left on your tracked website, and an offline conversion action (Import from clicks) created in Google Ads.">
      <Suspense>
        <SignInNotice />
      </Suspense>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <select aria-label="Google Ads account" value={account} disabled={!canConfigure} onChange={(e) => setAccount(e.target.value)} className="h-10 rounded-lg border border-input bg-card px-2 text-sm">
            {google.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <Input aria-label="Conversion action ID" className="w-60" inputMode="numeric" disabled={!canConfigure} value={action} onChange={(e) => setAction(e.target.value)} placeholder="Conversion action ID (ctId)" />
        </div>

        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-sm font-semibold">Send through</legend>
          {API_CHOICES.map((c) => (
            <label key={c.value} className="flex items-start gap-2 text-sm">
              <input type="radio" name="google-upload-api" className="mt-1" checked={uploadApi === c.value} disabled={!canConfigure} onChange={() => setUploadApi(c.value)} />
              <span>
                {c.label}
                <span className="block text-[0.8125rem] text-muted-foreground">{c.hint}</span>
              </span>
            </label>
          ))}
          <p className="text-[0.8125rem] text-muted-foreground">Applies to this whole workspace: Google customer lists in Ad audiences use the same choice.</p>
        </fieldset>

        {needsScope && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-[0.8125rem]">
            <span>Your Google sign-in hasn&apos;t allowed the Data Manager API yet. Sign in again with the same Google account and allow it; nothing else changes.</span>
            {canConfigure && (
              <Button size="sm" variant="outline" disabled={allow.isPending} onClick={() => allow.mutate()}>
                <KeyRound /> Allow Data Manager access
              </Button>
            )}
          </div>
        )}

        <label className="flex items-start gap-2 text-[0.8125rem] text-muted-foreground"><input className="mt-1" type="checkbox" checked={privacy} disabled={!canConfigure} onChange={(e) => setPrivacy(e.target.checked)} />My privacy policy covers sharing lead outcomes with Google.</label>
        <label className="flex items-start gap-2 text-[0.8125rem] text-muted-foreground">
          <input className="mt-1" type="checkbox" checked={consent} disabled={!canConfigure} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            The people behind these leads consented to Google using their data for ads (ad user data and ad personalization).
            <span className="block">Leave this unticked if you can&apos;t confirm it: Ashniva then sends no consent signal, and Google may use the conversions less for people in the EEA, UK and Switzerland.</span>
          </span>
        </label>
        <p className="text-[0.8125rem] text-muted-foreground">
          {uploadApi === "DATA_MANAGER"
            ? "A value entered after the conversion went out restates that conversion's value (same transaction id). It is still counted once."
            : "A value entered after the conversion went out is sent as a restatement adjustment of that conversion. It is still counted once."}
        </p>
        {google.pausedAt && <p className="text-sm text-destructive">Sending paused: {google.pauseReason}</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canConfigure || !valid || !privacy || needsScope || save.isPending} onClick={() => run(true)}>{google.enabled ? "Save" : "Turn on"}</Button>
          {google.enabled && <Button variant="outline" disabled={!canConfigure || save.isPending} onClick={() => run(false)}>Turn off</Button>}
        </div>
      </div>
    </SectionCard>
  );
}

/** Reads ?connected= / ?error= from the Google sign-in that came back here and shows a toast once. */
function SignInNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const { workspace } = useWorkspace();
  useEffect(() => {
    const connected = params.get("connected");
    const error = params.get("error");
    if (!connected && !error) return;
    if (connected && connected in PLATFORM_INFO) toast.success(`${PLATFORM_INFO[connected as Platform].name} signed in again`, { description: "Data Manager access is checked on the next save." });
    if (error) toast.error("Google sign-in failed", { description: error });
    router.replace(`/w/${workspace.id}/conversions`);
  }, [params, router, workspace.id]);
  return null;
}
