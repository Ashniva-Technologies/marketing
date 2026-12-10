"use client";

import { MailCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PortalBrand, PortalFooter, usePortalInfo } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/api";
import { portalApi } from "@/lib/portal-api";

/** Sign-in on the agency's domain: password, or a one-time link by email. */
export default function PortalLoginPage() {
  const info = usePortalInfo();
  const router = useRouter();
  const [mode, setMode] = useState<"password" | "link">(info.allowPassword ? "password" : "link");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "password") {
        await portalApi("/auth/login", { method: "POST", body: { email, password } });
        router.replace("/");
      } else {
        await portalApi("/auth/magic-link", { method: "POST", body: { email } });
        setSent(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-svh flex-col">
      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="surface-card w-full max-w-sm space-y-6 p-6 sm:p-7" style={{ borderTop: `3px solid ${info.color}` }}>
          <div className="space-y-3">
            <PortalBrand />
            <h1 className="text-xl font-bold tracking-[-0.01em]">Sign in to {info.appName}</h1>
          </div>
          {sent ? (
            <div role="status" className="space-y-2 text-sm">
              <MailCheck className="size-6" style={{ color: info.color }} aria-hidden />
              <p className="font-semibold">Check your email</p>
              <p className="text-muted-foreground">If {email} has access, a sign-in link is on its way. It works once and expires in 15 minutes.</p>
              <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setSent(false)}>
                Use a different email
              </Button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={submit} noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="portal-email">Email</Label>
                <Input id="portal-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              {mode === "password" && (
                <div className="space-y-1.5">
                  <Label htmlFor="portal-password">Password</Label>
                  <Input id="portal-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy || !email || (mode === "password" && !password)}>
                {mode === "password" ? "Sign in" : "Email me a sign-in link"}
              </Button>
              {info.allowPassword && info.allowMagicLink && (
                <button type="button" className="w-full text-center text-sm font-medium text-muted-foreground underline-offset-2 hover:underline" onClick={() => { setMode(mode === "password" ? "link" : "password"); setError(null); }}>
                  {mode === "password" ? "Email me a sign-in link instead" : "Sign in with a password instead"}
                </button>
              )}
            </form>
          )}
        </div>
      </main>
      <PortalFooter />
    </div>
  );
}
