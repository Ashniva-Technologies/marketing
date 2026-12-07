import { BRAND, PAID_PLANS, PLATFORM_INFO, VISIBLE_PLATFORMS, catalogSchema, defaultCatalog, money, type Catalog } from "@ashniva/shared";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Building2,
  CheckCircle2,
  FileText,
  Rocket,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { ProductPreview } from "@/components/marketing/product-preview";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: BarChart3,
    title: "One dashboard for every platform",
    body: "Spend, conversions, CPA and ROAS from Meta, Google, YouTube, LinkedIn and more, side by side.",
  },
  {
    icon: Rocket,
    title: "Build once, launch everywhere",
    body: "Create a campaign one time and launch it on Meta and Google together, with per-platform checks before it goes live.",
  },
  {
    icon: Bot,
    title: "Automation rules",
    body: "Pause poor performers, scale winners and get alerts automatically, with previews and a full run history.",
  },
  {
    icon: FileText,
    title: "Client-ready reports",
    body: "White-label PDF and Excel reports, emailed on schedule or shared as a live link with your branding.",
  },
  {
    icon: Sparkles,
    title: "AI assistant",
    body: "Generate on-brand ad copy within each platform's limits, and get plain-language insights on what to change.",
  },
  {
    icon: Building2,
    title: "Built for agencies",
    body: "A workspace per client, roles and permissions, an audit trail for every change and a public API.",
  },
];

const STEPS = [
  { title: "Create your workspace", body: "Sign up in under a minute. Add a workspace for each brand or client." },
  { title: "Connect your ad accounts", body: "Sign in with Meta and Google once. Pick which accounts belong where." },
  { title: "Manage everything here", body: "Track performance, adjust budgets and keep your team aligned." },
];

/** The owner's price list from the API; the shipped defaults if the API can't be reached. */
async function loadCatalog(): Promise<Catalog> {
  try {
    const res = await fetch(`${process.env.API_URL ?? "http://localhost:4100"}/api/catalog`, { next: { revalidate: 60 } });
    const parsed = catalogSchema.safeParse(await res.json());
    return parsed.success ? parsed.data : defaultCatalog();
  } catch {
    return defaultCatalog();
  }
}

export default async function LandingPage() {
  const catalog = await loadCatalog();
  return (
    <>
      {/* Hero */}
      <section className="relative isolate overflow-hidden">
        {/* Pastel glow: soft peach, lilac and sky blobs behind the hero */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,color-mix(in_oklch,var(--primary-soft)_90%,transparent),transparent_70%),radial-gradient(40%_40%_at_85%_30%,color-mix(in_oklch,var(--sky-soft)_70%,transparent),transparent_70%),radial-gradient(40%_40%_at_10%_40%,color-mix(in_oklch,var(--lilac-soft)_70%,transparent),transparent_70%)]"
        />
        <div className="mx-auto max-w-6xl px-5 pt-14 pb-20 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <Badge variant="outline" className="mb-6 gap-1.5 border-border/70 bg-card px-3 py-1 text-xs font-semibold shadow-soft-1 animate-rise">
              <span className="size-1.5 rounded-full bg-success" aria-hidden />
              {VISIBLE_PLATFORMS.length} ad platforms · campaign builder · AI assistant
            </Badge>
            <h1 className="text-[clamp(2.125rem,6vw,4rem)] leading-[1.03] font-extrabold tracking-[-0.03em] text-balance animate-rise [--i:1]">
              Every ad platform.
              <br />
              <span className="text-primary">One command center.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-[620px] text-[1.0625rem] leading-relaxed text-muted-foreground text-pretty animate-rise [--i:2]">
              {BRAND.name} brings your Meta, Google, YouTube and other ad accounts into one workspace, so your team can
              see what&apos;s working and act on it without switching tabs.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 animate-rise [--i:3] sm:flex-row">
              <Button asChild size="lg" className="px-6">
                <Link href="/signup">
                  Get started <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="px-6">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
            <p className="mt-3.5 text-[0.8125rem] text-muted-foreground animate-rise [--i:4]">Choose a plan to start using your workspace</p>
          </div>
          <div className="mx-auto mt-12 max-w-5xl rounded-[26px] border bg-card/60 p-2.5 shadow-soft-4 backdrop-blur-sm animate-rise [--i:5] sm:mt-14 sm:p-3.5">
            <ProductPreview />
          </div>
        </div>
      </section>

      {/* Platforms */}
      <section id="platforms" className="scroll-mt-20">
        <div className="mx-auto max-w-6xl px-5 py-10">
          <p className="text-center text-sm font-semibold text-muted-foreground">Works with the platforms your budget lives on</p>
          <div className="stagger mt-7 flex flex-wrap items-center justify-center gap-2.5">
            {VISIBLE_PLATFORMS.map((p) => {
              const live = PLATFORM_INFO[p].availability === "live";
              return (
                <span key={p} className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-card py-1.5 pr-3.5 pl-1.5 text-[0.8125rem] shadow-soft-1 transition-[translate,box-shadow] duration-200 ease-soft hover:-translate-y-px hover:shadow-soft-2">
                  <PlatformIcon platform={p} size="md" className="rounded-full" />
                  <span className="font-semibold">{PLATFORM_INFO[p].name}</span>
                  {!live && <span className="rounded-full bg-sunken px-1.5 py-px text-[0.6875rem] font-semibold text-muted-foreground">soon</span>}
                </span>
              );
            })}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-20">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
          <div className="max-w-2xl">
            <p className="text-sm font-bold text-primary">Why teams switch</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">Less tab-switching. More decisions.</h2>
            <p className="mt-4 text-[1.0625rem] text-muted-foreground">
              Everything a performance marketing team needs to run paid media across platforms.
            </p>
          </div>
          <div className="stagger mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <div key={f.title} className="surface-card lift p-[22px]">
                <span
                  className={`flex size-11 items-center justify-center rounded-[14px] ${
                    ["bg-primary-soft text-primary-ink", "bg-lilac-soft text-lilac-ink", "bg-sky-soft text-sky-ink"][i % 3]
                  }`}
                >
                  <f.icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-4 text-[1.0625rem] font-bold">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-y bg-sunken/60">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-bold text-primary">How it works</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">Up and running in minutes</h2>
          </div>
          <ol className="stagger mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="surface-card relative p-[22px]">
                <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground shadow-soft-1">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-[1.0625rem] font-bold">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="scroll-mt-20">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-bold text-primary">Pricing</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">Plans that grow with your client list</h2>
            <p className="mt-4 text-[1.0625rem] text-muted-foreground">
              Pick the plan that fits your team. Sign-up stays read-only until a plan is chosen.
              {catalog.gstPercent > 0 && ` Prices exclude ${catalog.gstPercent}% GST.`}
            </p>
          </div>
          <div className="stagger mt-12 grid gap-4 md:grid-cols-3">
            {PAID_PLANS.map((id) => {
              const p = catalog.plans[id];
              const featured = p.popular;
              return (
                <div
                  key={id}
                  className={`surface-card lift flex flex-col p-6 ${featured ? "border-primary/60 shadow-soft-3 ring-2 ring-primary" : ""}`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">{p.name}</h3>
                    {featured && <Badge>Most popular</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{p.audience}</p>
                  <p className="mt-5">
                    <span className="text-3xl font-extrabold tracking-[-0.02em] tabular">{money(p.priceMonthly, "INR")}</span>
                    <span className="text-sm text-muted-foreground"> /month</span>
                  </p>
                  <ul className="mt-6 space-y-3 text-sm">
                    {p.highlights.map((pt) => (
                      <li key={pt} className="flex items-center gap-2.5">
                        <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden /> {pt}
                      </li>
                    ))}
                  </ul>
                  <Button asChild variant={featured ? "default" : "outline"} className="mt-8 w-full">
                    <Link href="/signup">Get started</Link>
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-24">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[24px] border bg-linear-160 from-primary-soft via-[color-mix(in_oklch,var(--lilac-soft)_70%,var(--card))] to-[color-mix(in_oklch,var(--sky-soft)_70%,var(--card))] px-6 py-14 text-center shadow-soft-2 sm:px-16 sm:py-16">
          <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 size-96 -translate-x-1/2 rounded-full bg-[color-mix(in_oklch,var(--primary)_16%,transparent)] blur-3xl" />
          <div className="relative">
            <h2 className="text-3xl font-extrabold tracking-[-0.02em] text-balance sm:text-4xl">Bring your ad accounts together today</h2>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
              Set up your first workspace in minutes. Explore with sample data while your platform access is approved.
            </p>
            <Button asChild size="lg" className="mt-8 px-6">
              <Link href="/signup">
                Get started <ArrowRight />
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
