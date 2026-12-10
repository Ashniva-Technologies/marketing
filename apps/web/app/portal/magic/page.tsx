"use client";

import { LinkIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api";
import { portalApi } from "@/lib/portal-api";

/** Opens a one-time sign-in link from the email, then goes to the dashboard. */
function MagicLink() {
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = params.get("token") ?? "";
    // Drop the token from the address bar and history straight away.
    window.history.replaceState(null, "", "/magic");
    portalApi("/auth/magic", { method: "POST", body: { token } })
      .then(() => router.replace("/"))
      .catch((err) => setError(errorMessage(err)));
  }, [params, router]);

  if (!error) {
    return (
      <p role="status" className="py-24 text-center text-sm text-muted-foreground">
        Signing you in…
      </p>
    );
  }
  return (
    <div className="flex min-h-svh items-center justify-center px-5">
      <EmptyState
        className="surface-card w-full max-w-md"
        icon={LinkIcon}
        title="This link didn't work"
        description={error}
        action={<Button onClick={() => router.replace("/login")}>Back to sign in</Button>}
      />
    </div>
  );
}

export default function PortalMagicPage() {
  return (
    <Suspense>
      <MagicLink />
    </Suspense>
  );
}
