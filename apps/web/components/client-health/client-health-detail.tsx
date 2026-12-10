"use client";

import { FEEDBACK_EVERY_MONTHS, type ClientHealthDetailDTO, type ClientSuccessSettingsInput } from "@ashniva/shared";
import { RefreshCw, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/states";
import { FormField } from "@/components/form-field";
import { SettingsCard } from "@/components/settings/settings-card";
import { Button } from "@/components/ui/button";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { KpiTile } from "@/components/ui/kpi-tile";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { clientHealthApi, clientHealthKeys, useClientHealth, useInvalidate } from "@/lib/client-health-queries";
import { dateTime, longDate, shortDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { HealthBadge, RatingPill, ScoreNumber, npsText } from "./health-ui";

const historyConfig = { score: { label: "Score", color: "var(--chart-1)" } } satisfies ChartConfig;
const EVERY_LABEL: Record<number, string> = { 1: "Every month", 2: "Every 2 months", 3: "Every 3 months", 6: "Every 6 months" };

/** One client: today's score and why, its history, the account owner and the feedback survey. */
export function ClientHealthDetail({ workspaceId }: { workspaceId: string }) {
  const q = useClientHealth(workspaceId);
  const invalidate = useInvalidate();
  const [refreshing, setRefreshing] = useState(false);
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />;
  const d = q.data;
  if (!d) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="space-y-4">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await clientHealthApi.refresh(workspaceId);
      await invalidate(clientHealthKeys.detail(workspaceId));
      toast.success("Score updated");
    } catch (err) {
      toastError(err);
    } finally {
      setRefreshing(false);
    }
  }

  const c = d.current;
  return (
    <div className="space-y-6">
      <section aria-label="Today's score" className="grid gap-3 sm:grid-cols-3">
        <KpiTile
          lift={false}
          label="Health score"
          value={<ScoreNumber score={c?.score ?? null} level={c?.level ?? null} />}
          delta={<HealthBadge level={c?.level ?? null} />}
          footnote={c ? `Computed ${dateTime(c.computedAt)}` : "Not scored yet"}
        />
        <KpiTile lift={false} label="NPS (120 days)" value={npsText(d.feedback.nps)} footnote={`${d.feedback.responses} ${d.feedback.responses === 1 ? "answer" : "answers"}`} />
        <KpiTile lift={false} label="Average rating" value={d.feedback.average == null ? "—" : `${d.feedback.average}/10`} footnote="0 to 10, last 120 days" />
      </section>

      <SectionCard
        title="Why this score"
        description="Each part scores 0–100 and counts by its weight. Parts that don't apply yet (no goals, no invoices, no feedback) are left out and the rest scale up."
        action={
          <Button size="sm" variant="outline" onClick={refresh} loading={refreshing}>
            <RefreshCw /> Refresh now
          </Button>
        }
        flush
      >
        {!c ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">The worker scores every client once a day. Use “Refresh now” to score this one now.</p>
        ) : (
          <>
            {c.reasons.length > 0 && (
              <ul className="mx-5 mb-4 space-y-1 rounded-lg bg-warning-soft/60 px-4 py-3 text-sm">
                {c.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Part</TableHead>
                  <TableHead className="text-right">Weight</TableHead>
                  <TableHead className="text-right">Part score</TableHead>
                  <TableHead className="text-right">Points lost</TableHead>
                  <TableHead>What we saw</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {c.components.map((p) => (
                  <TableRow key={p.key} className={p.applicable ? undefined : "text-muted-foreground"}>
                    <TableCell className="font-semibold">{p.label}</TableCell>
                    <TableCell className="text-right tabular">{p.weight}</TableCell>
                    <TableCell className="text-right tabular">{p.score ?? "—"}</TableCell>
                    <TableCell className="text-right tabular">{p.applicable && p.pointsLost > 0 ? `−${p.pointsLost}` : "—"}</TableCell>
                    <TableCell>{p.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </SectionCard>

      <SectionCard title="Last 90 days" description="Healthy is 70 or more, Watch 45 to 69, At risk under 45. The account owner gets an alert when the level gets worse or the score drops 10 points in a week.">
        {d.history.length < 2 ? (
          <p className="text-sm text-muted-foreground">The chart fills in as daily scores come in.</p>
        ) : (
          <ChartContainer config={historyConfig} className="aspect-auto h-[240px] w-full">
            <LineChart data={d.history}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tickFormatter={shortDate} minTickGap={24} />
              <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={32} />
              <ReferenceLine y={70} stroke="var(--success)" strokeDasharray="4 4" />
              <ReferenceLine y={45} stroke="var(--destructive)" strokeDasharray="4 4" />
              <Tooltip labelFormatter={(l) => longDate(String(l))} />
              <Line type="monotone" dataKey="score" stroke="var(--color-score)" strokeWidth={2} dot={false} />
            </LineChart>
          </ChartContainer>
        )}
      </SectionCard>

      <SuccessSettings key={JSON.stringify(d.settings)} workspaceId={workspaceId} data={d} />
      <FeedbackResults workspaceId={workspaceId} data={d} />

      <SectionCard title="How the score is weighted" description="The same weights for every client, so scores compare fairly.">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {d.weights.map((w) => (
            <li key={w.key}>
              <span className="font-semibold">
                {w.label} · {w.weight}
              </span>
              <span className="text-muted-foreground"> — {w.description}</span>
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}

function SuccessSettings({ workspaceId, data }: { workspaceId: string; data: ClientHealthDetailDTO }) {
  const invalidate = useInvalidate();
  const [s, setS] = useState<ClientSuccessSettingsInput>({
    ownerId: data.settings.ownerId,
    feedbackEnabled: data.settings.feedbackEnabled,
    feedbackEveryMonths: data.settings.feedbackEveryMonths,
    feedbackDay: data.settings.feedbackDay,
  });
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const set = <K extends keyof ClientSuccessSettingsInput>(k: K, v: ClientSuccessSettingsInput[K]) => setS((p) => ({ ...p, [k]: v }));

  async function save() {
    setBusy("save");
    try {
      await clientHealthApi.saveSettings(workspaceId, s);
      await invalidate(clientHealthKeys.detail(workspaceId));
      toast.success("Saved");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }
  async function send() {
    setBusy("send");
    try {
      const r = await clientHealthApi.sendSurvey(workspaceId);
      toast.success(`Survey sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}${r.alreadyAnswered ? ` (${r.alreadyAnswered} already answered this month)` : ""}`);
      await invalidate(clientHealthKeys.detail(workspaceId));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard
      title="Account owner and feedback survey"
      description="The account owner gets health alerts and a task when the client gives a low rating (0–6). The survey asks “How likely are you to recommend us?” by email with one-click 0–10 links, and in the client portal."
      footer={
        <>
          <Button size="sm" variant="outline" onClick={send} loading={busy === "send"} disabled={!!busy || data.recipients.length === 0}>
            <Send /> Send survey now
          </Button>
          <Button size="sm" onClick={save} loading={busy === "save"} disabled={!!busy}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="ch-owner" label="Account owner">
          <Select value={s.ownerId ?? "none"} onValueChange={(v) => set("ownerId", v === "none" ? null : v)}>
            <SelectTrigger id="ch-owner" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not set (owners and admins)</SelectItem>
              {data.team.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
          <div>
            <p className="text-sm font-semibold">Send the survey on a schedule</p>
            <p className="text-xs text-muted-foreground">{data.settings.nextFeedbackAt ? `Next: ${dateTime(data.settings.nextFeedbackAt)}` : "Off"}</p>
          </div>
          <Switch checked={s.feedbackEnabled} onCheckedChange={(v) => set("feedbackEnabled", v)} aria-label="Send the survey on a schedule" />
        </div>
        <FormField id="ch-every" label="How often">
          <Select value={String(s.feedbackEveryMonths)} onValueChange={(v) => set("feedbackEveryMonths", Number(v))} disabled={!s.feedbackEnabled}>
            <SelectTrigger id="ch-every" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FEEDBACK_EVERY_MONTHS.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {EVERY_LABEL[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id="ch-day" label="Day of the month" hint="At 10:00 in the workspace's time zone.">
          <Select value={String(s.feedbackDay)} onValueChange={(v) => set("feedbackDay", Number(v))} disabled={!s.feedbackEnabled}>
            <SelectTrigger id="ch-day" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      <div className="mt-5 text-sm">
        <p className="font-semibold">Who gets it</p>
        {data.recipients.length === 0 ? (
          <p className="text-muted-foreground">Nobody yet. Add contacts with an email in Settings → Client updates, or invite the client to the portal.</p>
        ) : (
          <p className="text-muted-foreground">{data.recipients.map((r) => `${r.name} <${r.email}>`).join(", ")}</p>
        )}
      </div>
    </SettingsCard>
  );
}

function FeedbackResults({ workspaceId, data }: { workspaceId: string; data: ClientHealthDetailDTO }) {
  const f = data.feedback;
  return (
    <SectionCard flush title="Feedback" description="Each round's answers and the latest ratings. A rating of 6 or less makes a task for the account owner.">
      {f.byRound.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">No survey sent yet.</p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Round</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Answers</TableHead>
                <TableHead className="text-right">Average</TableHead>
                <TableHead className="text-right">NPS</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {f.byRound.map((r) => (
                <TableRow key={r.round}>
                  <TableCell className="font-semibold">{r.round}</TableCell>
                  <TableCell className="text-right tabular">{r.sent}</TableCell>
                  <TableCell className="text-right tabular">{r.responses}</TableCell>
                  <TableCell className="text-right tabular">{r.average ?? "—"}</TableCell>
                  <TableCell className="text-right tabular">{npsText(r.nps)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ul className="divide-y border-t">
            {f.recent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-3 px-5 py-3 text-sm">
                <RatingPill score={r.score} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {r.name ?? r.email ?? "Client"} <span className="font-normal text-muted-foreground">· {r.round}</span>
                  </p>
                  {r.comment && <p className="mt-0.5 whitespace-pre-line">“{r.comment}”</p>}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {r.respondedAt ? `Answered ${dateTime(r.respondedAt)}${r.channel === "portal" ? " in the portal" : r.channel === "email" ? " from the email" : ""}` : r.sentAt ? `Sent ${dateTime(r.sentAt)}, no answer yet` : "Not sent"}
                  </p>
                </div>
                {r.taskId && (
                  <Link href={`/w/${workspaceId}/tasks?task=${r.taskId}`} className="text-sm font-semibold text-primary hover:underline">
                    Open task
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </SectionCard>
  );
}
