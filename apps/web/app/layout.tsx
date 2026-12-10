import { BRAND } from "@ashniva/shared";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import Script from "next/script";
import { Providers } from "@/components/providers";
import { RegisterServiceWorker } from "@/components/pwa/register-sw";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: `${BRAND.name} · ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description:
    "Run and measure Meta, Google, YouTube and LinkedIn ads from one dashboard. Built for marketing teams and agencies.",
  applicationName: BRAND.name,
  // Installable app (PWA); client portals override this with their own branded manifest.
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: BRAND.shortName, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbf5f1" },
    { media: "(prefers-color-scheme: dark)", color: "#1b1512" },
  ],
};

/**
 * Central Control installation. Production builds use the ads site's installation;
 * local development only loads it when NEXT_PUBLIC_CONTROL_INSTALLATION is set,
 * because the installation rejects localhost.
 */
const CONTROL_INSTALLATION =
  process.env.NEXT_PUBLIC_CONTROL_INSTALLATION ??
  (process.env.NODE_ENV === "production" ? "inst_8d376e4c01a58ee0ef363e37988d89c7" : undefined);

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${jakarta.variable} ${geistMono.variable} h-full`} suppressHydrationWarning>
      <body className="min-h-full">
        <Providers>{children}</Providers>
        <RegisterServiceWorker />
        {CONTROL_INSTALLATION && (
          <Script
            src={`https://control.ashniva.com/api/v1/public/loader.js?i=${CONTROL_INSTALLATION}`}
            strategy="beforeInteractive"
            data-installation-id={CONTROL_INSTALLATION}
          />
        )}
      </body>
    </html>
  );
}
