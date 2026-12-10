"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AuthResult } from "@/components/auth/auth-ui";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}

function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const queryClient = useQueryClient();
  const [state, setState] = useState<{ status: "pending" } | { status: "done" } | { status: "error"; message: string }>(
    token ? { status: "pending" } : { status: "error", message: "This verification link is missing its token." },
  );
  // Links are single-use, so a second (dev double-mount) request would report the link as used.
  const sent = useRef(false);

  useEffect(() => {
    if (!token || sent.current) return;
    sent.current = true;
    api("/auth/verify-email", { method: "POST", body: { token } })
      .then(() => {
        setState({ status: "done" });
        void queryClient.invalidateQueries({ queryKey: qk.me });
      })
      .catch((err: unknown) =>
        setState({ status: "error", message: err instanceof Error ? err.message : "Couldn't verify your email." }),
      );
  }, [token, queryClient]);

  if (state.status === "pending") {
    return (
      <div role="status" className="flex flex-col items-center gap-3 text-center text-sm text-muted-foreground animate-rise">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary-ink shadow-soft-1">
          <Loader2 className="size-6 animate-spin" aria-hidden />
        </span>
        Verifying your email…
      </div>
    );
  }

  const ok = state.status === "done";
  return (
    <AuthResult
      icon={ok ? CheckCircle2 : AlertCircle}
      tone={ok ? "success" : "danger"}
      title={ok ? "Email verified" : "Link not valid"}
      action={
        <Button asChild size="lg" className="w-full">
          <Link href="/app">{ok ? "Continue" : "Go to the app"}</Link>
        </Button>
      }
    >
      {state.status === "done" ? "Thanks for confirming your email address." : state.message}
    </AuthResult>
  );
}
