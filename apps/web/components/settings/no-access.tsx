import { Lock } from "lucide-react";
import { Card } from "@/components/ui/card";

/** Shown when someone opens a settings page their role can't change. */
export function NoAccess({ what }: { what: string }) {
  return (
    <Card className="items-center gap-2 px-6 py-12 text-center animate-rise">
      <span className="mb-1.5 flex size-[52px] items-center justify-center rounded-2xl bg-neutral-soft text-muted-foreground shadow-soft-1">
        <Lock className="size-[22px]" aria-hidden />
      </span>
      <h3 className="text-base font-bold tracking-[-0.01em]">You can&apos;t change {what}</h3>
      <p className="max-w-sm text-sm text-muted-foreground">Ask an owner or admin of your organization if something needs to change here.</p>
    </Card>
  );
}
