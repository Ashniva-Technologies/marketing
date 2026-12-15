"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** A mailto: link does nothing on a computer without a mail app, so show the address with copy and open buttons. */
export function ContactSales({
  email,
  href,
  label,
  variant = "outline",
  subject,
  className = "w-full",
}: {
  email: string;
  href: string;
  label: string;
  variant?: "default" | "outline";
  /** What the person is asking about, e.g. "Growth plan". */
  subject: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(email);
      toast.success("Email address copied");
    } catch {
      toast.error("Couldn't copy. Select the address and copy it by hand.");
    }
  }
  return (
    <>
      <Button variant={variant} className={className} onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Get the {subject}</DialogTitle>
            <DialogDescription>Online checkout isn&apos;t switched on yet. Email us and we will set it up and send the invoice.</DialogDescription>
          </DialogHeader>
          <p className="rounded-lg border bg-sunken px-3 py-2 text-sm font-semibold select-all">{email}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => void copy()}>Copy email</Button>
            <Button asChild><a href={href}>Open mail app</a></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
