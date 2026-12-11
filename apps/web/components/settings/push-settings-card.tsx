"use client";

import { PUSH_TYPES, type PushStatusDTO, type PushType } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Laptop, Smartphone, Trash2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { SettingsCard } from "@/components/settings/settings-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";
import { currentSubscription, disablePush, enablePush, needsHomeScreen, pushSupported } from "@/lib/push";

const KEY = ["push-status"];

type BrowserEnv = { supported: boolean; homeScreen: boolean };
let cachedEnv: BrowserEnv | undefined;
const browserEnv = () => (cachedEnv ??= { supported: pushSupported(), homeScreen: needsHomeScreen() });
const noSubscribe = () => () => undefined;

/** Settings → Notifications: push on this device, which alerts come as push, and the user's devices. */
export function PushSettingsCard() {
  const queryClient = useQueryClient();
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  // Browser checks run after mount so the server render and the first client render match.
  const env = useSyncExternalStore(noSubscribe, browserEnv, () => null);
  const supported = env?.supported ?? false;
  const status = useQuery({ queryKey: [...KEY, endpoint], queryFn: () => api<PushStatusDTO>("/push", { query: { endpoint: endpoint ?? undefined } }), enabled: endpoint !== undefined });

  useEffect(() => {
    void currentSubscription()
      .then((s) => setEndpoint(s?.endpoint ?? null))
      .catch(() => setEndpoint(null));
  }, []);

  const data = status.data;
  const onHere = !!data?.devices.some((d) => d.current);

  async function turnOn() {
    if (!data?.publicKey) return;
    setBusy(true);
    try {
      await enablePush(data.publicKey);
      const sub = await currentSubscription();
      setEndpoint(sub?.endpoint ?? null);
      await queryClient.invalidateQueries({ queryKey: KEY });
      toast.success("Push notifications are on for this device");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await disablePush();
      setEndpoint(null);
      await queryClient.invalidateQueries({ queryKey: KEY });
      toast.success("Push notifications are off for this device");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function setType(type: PushType, on: boolean) {
    if (!data) return;
    const types = on ? [...new Set([...data.types, type])] : data.types.filter((t) => t !== type);
    queryClient.setQueryData([...KEY, endpoint], { ...data, types });
    try {
      await api("/push/preferences", { method: "PUT", body: { types } });
    } catch (err) {
      queryClient.setQueryData([...KEY, endpoint], data);
      toastError(err);
    }
  }

  async function remove(id: string) {
    try {
      await api("/push/subscriptions", { method: "DELETE", body: { id } });
      await queryClient.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      toastError(err);
    }
  }

  async function test() {
    try {
      const r = await api<{ sent: number; devices: number }>("/push/test", { method: "POST" });
      toast.success(`Test sent to ${r.sent} of ${r.devices} ${r.devices === 1 ? "device" : "devices"}`);
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <SettingsCard
      title="Push notifications"
      description="Get urgent alerts on your phone or computer, even when the app is closed. Choose the alerts below; they apply to every device you turn on."
      footer={
        onHere ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => void test()}>
              Send a test
            </Button>
            <Button size="sm" variant="outline" onClick={() => void turnOff()} loading={busy}>
              Turn off on this device
            </Button>
          </>
        ) : data?.configured && supported && !env?.homeScreen ? (
          <Button size="sm" onClick={() => void turnOn()} loading={busy}>
            <BellRing /> Turn on for this device
          </Button>
        ) : undefined
      }
    >
      {!env ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : !supported ? (
        <p className="text-sm text-muted-foreground">This browser doesn&apos;t support push notifications.</p>
      ) : env.homeScreen ? (
        <p className="text-sm text-muted-foreground">On iPhone and iPad, first add this app to your Home Screen (Share → Add to Home Screen), open it from there, then turn on push here.</p>
      ) : status.isError ? (
        <p className="text-sm text-destructive">{status.error.message}</p>
      ) : !data ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : !data.configured ? (
        <p className="text-sm text-muted-foreground">Push isn&apos;t set up on this server yet (VAPID keys are missing). Ask your administrator.</p>
      ) : (
        <div className="space-y-5">
          <ul className="-my-3 divide-y">
            {PUSH_TYPES.map((t) => (
              <li key={t.key} className="flex items-center justify-between gap-6 py-3">
                <label htmlFor={`push-${t.key}`} className="min-w-0 cursor-pointer">
                  <div className="text-sm font-semibold">{t.label}</div>
                  <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">{t.description}</div>
                </label>
                <Switch id={`push-${t.key}`} checked={data.types.includes(t.key)} disabled={data.devices.length === 0} onCheckedChange={(on) => void setType(t.key, on)} />
              </li>
            ))}
          </ul>
          {data.devices.length > 0 && (
            <div className="space-y-2">
              <div className="text-[13px] font-semibold">Your devices</div>
              <ul className="space-y-1.5">
                {data.devices.map((d) => {
                  const mobile = /Mobile|Android|iPhone|iPad/i.test(d.userAgent ?? "");
                  const Icon = mobile ? Smartphone : Laptop;
                  return (
                    <li key={d.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">
                        {deviceName(d.userAgent)}
                        {d.current && <span className="text-muted-foreground"> · this device</span>}
                      </span>
                      <Button size="icon" variant="ghost" className="size-8" aria-label="Remove device" onClick={() => void remove(d.id)}>
                        <Trash2 />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </SettingsCard>
  );
}

function deviceName(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}
