import type { Metadata } from "next";
import { PortalShell } from "@/components/portal/portal-shell";

/**
 * Client portal on an agency's own domain. proxy.ts rewrites every page of a verified portal
 * domain here; the API only serves /api/portal/* on such a domain. Branding (name, colours,
 * icon) comes from /api/portal/info, so nothing of this app's own brand is shown.
 */
export const metadata: Metadata = {
  title: { absolute: "Client portal" },
  description: "Your marketing results.",
  applicationName: "Client portal",
  manifest: "/api/portal/manifest.webmanifest",
  robots: { index: false, follow: false },
};

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <PortalShell>{children}</PortalShell>;
}
