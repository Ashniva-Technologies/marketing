import { BRAND, PLATFORM_INFO, VISIBLE_PLATFORMS } from "@ashniva/shared";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { PlatformIcon } from "@/components/platform-icon";

const POINTS = [
  "Connect Meta, Google, YouTube and more in minutes",
  "One dashboard for spend, conversions and ROAS",
  "Pause campaigns and change budgets without switching tabs",
  "Workspaces, roles and an audit trail for every change",
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-w-0 flex-col px-5 py-7 sm:px-10">
        <Link href="/" className="w-fit rounded-lg transition-opacity hover:opacity-80">
          <Logo />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[380px] animate-rise">{children}</div>
        </div>
        <p className="text-[0.8125rem] text-muted-foreground">
          © {new Date().getFullYear()} {BRAND.company} ·{" "}
          <Link href="/privacy" className="transition-colors hover:text-foreground">
            Privacy
          </Link>{" "}
          ·{" "}
          <Link href="/terms" className="transition-colors hover:text-foreground">
            Terms
          </Link>
        </p>
      </div>

      <aside className="relative m-3.5 hidden overflow-hidden rounded-2xl border bg-linear-160 from-primary-soft via-[color-mix(in_oklch,var(--lilac-soft)_70%,var(--card))] to-[color-mix(in_oklch,var(--sky-soft)_70%,var(--card))] shadow-soft-1 lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-20 size-80 rounded-full bg-[color-mix(in_oklch,var(--primary)_18%,transparent)] blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-28 -left-16 size-80 rounded-full bg-[color-mix(in_oklch,var(--sky-soft)_80%,transparent)] blur-3xl"
        />
        <div className="relative z-10 flex w-full flex-col justify-between gap-6 p-12 text-foreground xl:p-14">
          <div className="stagger flex flex-wrap gap-2">
            {VISIBLE_PLATFORMS.map((p) => (
              <span
                key={p}
                className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-card/70 py-1 pr-3 pl-1 text-xs font-semibold text-foreground shadow-soft-1 backdrop-blur"
              >
                <PlatformIcon platform={p} size="sm" className="rounded-full" />
                {PLATFORM_INFO[p].name.replace(" Ads", "")}
              </span>
            ))}
          </div>

          <div className="max-w-md animate-rise [--i:3]">
            <h2 className="text-3xl leading-[1.1] font-extrabold tracking-[-0.02em] xl:text-4xl">
              Every ad platform.
              <br />
              <span className="text-muted-foreground">One command center.</span>
            </h2>
            <ul className="mt-7 space-y-3">
              {POINTS.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-[15px] text-foreground/90">
                  <CheckCircle2 className="mt-0.5 size-[18px] shrink-0 text-primary" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex max-w-md items-start gap-3 rounded-2xl border border-border/70 bg-card/75 p-4 shadow-soft-2 backdrop-blur-md animate-rise [--i:5]">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-bold">Secure by design</p>
              <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
                Platform access tokens are encrypted at rest, every action is permission-checked, and every change is
                recorded in your activity log.
              </p>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
