"use client";

import type { PortalInfoDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { FileX } from "lucide-react";
import { createContext, useContext, useEffect } from "react";
import { EmptyState } from "@/components/app/states";
import { Skeleton } from "@/components/ui/skeleton";
import { portalApi } from "@/lib/portal-api";

const PortalInfoContext = createContext<PortalInfoDTO | null>(null);

/** The portal's branding (agency name, colours, logo, support contact). */
export function usePortalInfo(): PortalInfoDTO {
  const info = useContext(PortalInfoContext);
  if (!info) throw new Error("usePortalInfo outside PortalShell");
  return info;
}

/** Swaps the tab icon and theme colour for the agency's own. */
function useBrandHead(info: PortalInfoDTO | undefined) {
  useEffect(() => {
    if (!info) return;
    document.title = info.appName;
    for (const el of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')) el.remove();
    const icon = info.faviconUrl ?? info.logoUrl;
    if (icon) {
      for (const rel of ["icon", "apple-touch-icon"]) {
        const link = document.createElement("link");
        link.rel = rel;
        link.href = icon;
        document.head.appendChild(link);
      }
    }
    for (const el of document.querySelectorAll('meta[name="theme-color"]')) el.remove();
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = info.color;
    document.head.appendChild(meta);
  }, [info]);
}

export function PortalShell({ children }: { children: React.ReactNode }) {
  const info = useQuery({ queryKey: ["portal-info"], queryFn: () => portalApi<PortalInfoDTO>("/info", { redirectOn401: false }), retry: false, staleTime: 5 * 60_000 });
  useBrandHead(info.data);

  if (info.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <EmptyState className="surface-card w-full max-w-md" icon={FileX} title="This portal isn't available" description="It may have been turned off. Contact the agency that sent you this address." />
      </div>
    );
  }
  if (!info.data) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="mx-auto max-w-6xl space-y-4 px-5 py-10">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }
  const style = { "--primary": info.data.color, "--ring": info.data.color, "--portal-accent": info.data.accentColor ?? info.data.color } as React.CSSProperties;
  return (
    <PortalInfoContext.Provider value={info.data}>
      <div className="min-h-svh bg-background" style={style}>
        {children}
      </div>
    </PortalInfoContext.Provider>
  );
}

/** The agency's logo, or its name in its colour. */
export function PortalBrand({ className }: { className?: string }) {
  const info = usePortalInfo();
  return info.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={info.logoUrl} alt={info.appName} className={className ?? "max-h-8 max-w-[180px] object-contain"} />
  ) : (
    <span className="truncate text-base font-extrabold tracking-[-0.01em]" style={{ color: info.color }}>
      {info.appName}
    </span>
  );
}

/** Support contact and, unless the agency's plan removes it, "Powered by". */
export function PortalFooter() {
  const info = usePortalInfo();
  return (
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-5 pt-4 pb-8 text-center text-xs text-muted-foreground">
      {info.supportEmail && (
        <a className="underline-offset-2 hover:underline" href={`mailto:${info.supportEmail}`}>
          Help: {info.supportEmail}
        </a>
      )}
      {info.supportUrl && (
        <a className="underline-offset-2 hover:underline" href={info.supportUrl} target="_blank" rel="noopener noreferrer">
          Support
        </a>
      )}
      {info.poweredBy && <span>Powered by Ashniva Ads</span>}
    </footer>
  );
}
