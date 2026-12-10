"use client";

import { SITE_LINKED_DOMAINS_MAX, siteDomainSchema, type SitePropertyDTO } from "@ashniva/shared";
import { Link2, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { toastError } from "@/lib/forms";
import { useLinkedDomains, useSaveLinkedDomains } from "@/lib/site-multitouch-queries";

/** Cross-domain tracking: the site's other domains, so a visitor going from one to another stays one visitor and one visit. */
export function LinkedDomainsCard({ workspaceId, property, canManage }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean }) {
  const current = useLinkedDomains(workspaceId, property.id);
  const save = useSaveLinkedDomains(workspaceId, property.id);
  // null until edited: the saved list is shown as it is.
  const [edited, setEdited] = useState<string[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saved = current.data?.domains;
  const list = edited ?? saved ?? [];
  const setList = (f: (l: string[]) => string[]) => setEdited(f(list));
  const changed = !!saved && list.join(",") !== saved.join(",");

  const add = () => {
    const parsed = siteDomainSchema.safeParse(draft);
    if (!parsed.success || parsed.data.startsWith("localhost")) return setError("Enter a website address, like book.example.com");
    const host = parsed.data;
    if (host === property.domain || host.endsWith(`.${property.domain}`)) return setError(`${host} is part of ${property.domain}, which is already tracked.`);
    if (list.includes(host)) return setError("That domain is already in the list.");
    setList((l) => [...l, host]);
    setDraft("");
    setError(null);
  };

  return (
    <SectionCard rise title="Linked domains" description={`Other domains of this site, like a booking or checkout page on a different address. A visitor who goes from ${property.domain} to one of them stays one visitor and one visit, and it is not counted as a referral.`}>
      <div className="space-y-3">
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">No linked domains. Only {property.domain} and its subdomains are tracked.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {list.map((d) => (
              <li key={d} className="inline-flex items-center gap-1.5 rounded-lg border bg-card py-1 pr-1 pl-2.5 text-sm font-medium">
                <Link2 className="size-3.5 text-muted-foreground" aria-hidden />
                {d}
                {canManage && (
                  <button type="button" aria-label={`Remove ${d}`} onClick={() => setList((l) => l.filter((x) => x !== d))} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                    <X className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <>
            <div className="flex flex-wrap gap-2">
              <Input
                aria-label="Linked domain"
                aria-invalid={!!error}
                className="min-w-52 flex-1"
                value={draft}
                placeholder="book.example.com"
                disabled={list.length >= SITE_LINKED_DOMAINS_MAX}
                onChange={(e) => { setDraft(e.target.value); setError(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
              />
              <Button variant="outline" disabled={!draft.trim() || list.length >= SITE_LINKED_DOMAINS_MAX} onClick={add}><Plus />Add</Button>
              <Button disabled={!changed || save.isPending} onClick={() => save.mutate(list, { onSuccess: () => { setEdited(null); toast.success(list.length ? "Linked domains saved" : "Linked domains removed"); }, onError: toastError })}>Save</Button>
            </div>
            {error && <p role="alert" className="text-[0.8125rem] text-destructive">{error}</p>}
          </>
        )}
        <ul className="list-disc space-y-1 pl-5 text-[0.8125rem] text-muted-foreground">
          <li>Put the same script, with the same key, on every linked domain. Up to {SITE_LINKED_DOMAINS_MAX} domains.</li>
          <li>Links and forms that go to a linked domain get a short code (<code>_ash</code>) that works for two minutes. The page it opens removes it from the address straight away.</li>
        </ul>
      </div>
    </SectionCard>
  );
}
