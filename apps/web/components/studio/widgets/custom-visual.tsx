"use client";

import type { StudioResult } from "@ashniva/shared";
import { useCallback, useEffect, useRef } from "react";

/** https anywhere, or a page served from this app. Either way it runs with no access to the app or the sign-in. */
export const visualUrlOk = (url: string) => /^https:\/\/[^/]/.test(url) || /^\/[^/\\]/.test(url);

/**
 * Someone's own chart in a sandboxed frame. `allow-scripts` without `allow-same-origin` gives the page an origin of its
 * own, so it can't read cookies, storage or this document. It gets only this widget's numbers, by message.
 */
export function CustomVisual({ url, title, result }: { url: string; title: string; result: StudioResult }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const send = useCallback(() => {
    // "*" because a sandboxed frame has no origin to name; the message goes to this frame only.
    frame.current?.contentWindow?.postMessage({ type: "ashniva:data", columns: result.columns, rows: result.rows, totals: result.totals, currency: result.currency }, "*");
  }, [result]);
  useEffect(() => {
    send();
    const onMessage = (e: MessageEvent) => e.source === frame.current?.contentWindow && (e.data as { type?: string } | null)?.type === "ashniva:ready" && send();
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);
  if (!visualUrlOk(url)) return <div className="flex size-full items-center justify-center text-sm text-muted-foreground">Add the address of your visual</div>;
  return <iframe ref={frame} src={url} title={title} onLoad={send} sandbox="allow-scripts" referrerPolicy="no-referrer" className="size-full border-0" />;
}
